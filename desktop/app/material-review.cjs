'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { inspectMedia } = require('./qianchuan.cjs');
const { run, VIDEO } = require('./studio.cjs');

const COPY_LIMIT = 100_000;
const SUBTITLE_CODECS = new Set(['subrip', 'webvtt', 'mov_text', 'ass', 'ssa', 'text']);
const CUE_TIME = /^(?:(\d{1,3}):)?(\d{2}):(\d{2})[,.](\d{3})\s+-->\s+(?:(\d{1,3}):)?(\d{2}):(\d{2})[,.](\d{3})(?:\s+.*)?$/;

const copyRules = [
  ['医疗化功效', '重点核对', /根治|治愈|包治|替代药物|停药也能|治疗(?:糖尿病|高血压|关节炎|失眠)/, '核对商品类别、宣传资质与许可范围。普通商品删除治疗表述，改为可核实的用途或使用方式。'],
  ['保证结果', '重点核对', /(?:100\s*%|百分之百)(?:有效|治愈|见效|成功|无效退款)|(?:保证|承诺)(?:有效|见效|改善|瘦|祛|去除)|永久(?:有效|不反弹)|无任何副作用|零副作用|一次见效/, '删除效果或安全保证。保留有依据的事实，并说明适用条件。'],
  ['限定时间见效', '重点核对', /[一二三四五六七八九十百\d]+\s*(?:个?小时|天|周|分钟|秒|个月)(?:之?内|后)?(?:立刻|马上|就能|就可|就)?(?:见效|治愈|减掉|瘦\s*[一二三四五六七八九十百\d])/, '删除无法证实的见效时间和幅度，核对前后对比画面、字幕与口播。'],
  ['极限或价格对比用语', '建议核对', /国家级|最高级|全网最低|全国第一|行业第一|全网第一|唯一有效|销量第一|史上最低|最佳/, '核对比较范围、统计口径、时间和证据。可以改写为商品的客观参数。'],
  ['背书与效果对比', '建议核对', /专家推荐|权威认证|医生推荐|官方指定|前后对比|使用前后/, '核对推荐身份、授权和对比条件，确认能提供相关依据。'],
  ['促销条件', '建议核对', /免费领|0\s*元领|最后\s*\d+\s*(?:单|件)|仅限今天|无门槛|全场半价/, '核对活动有效期、参加门槛、数量和实际成交条件，字幕和商品页口径保持一致。'],
];

const rejectionRules = [
  [/码率|分辨率|宽高比|时长|文件大小|封装|编码|比例不符合/, '上传规格', '按平台给出的参数调整导出，再重新检查规格。'],
  [/功效|医疗|治疗|虚假|夸大|效果|承诺|极限词|绝对化|人设|推荐证明/, '宣传表述', '在标题、口播、字幕与画面中定位原句，按商品资质补证或修改。'],
  [/不一致|货不对板|落地页|货品不符|商品不符/, '商品一致性', '逐一核对视频里的商品、型号、价格、赠品与落地页。'],
  [/资质|授权|侵权|版权|搬运|肖像|商标/, '资质与权利', '核实素材来源及商品、音乐、肖像、商标授权，必要时更换素材。'],
  [/画质|黑帧|模糊|水印|音画|画面质量|低质/, '播放与画面', '检查平台指出的片段，修复模糊、黑屏、画面遮挡或音画不同步。'],
];

function seconds(hours, minutes, secs, ms) {
  return Number(hours || 0) * 3600 + Number(minutes) * 60 + Number(secs) + Number(ms) / 1000;
}

function parseCopy(text, source) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const cues = [];
  for (let i = 0; i < lines.length; i++) {
    const match = CUE_TIME.exec(lines[i].trim());
    if (!match) continue;
    const start = seconds(...match.slice(1, 5));
    const end = seconds(...match.slice(5, 9));
    const body = [];
    while (i + 1 < lines.length && lines[i + 1].trim() && !CUE_TIME.test(lines[i + 1].trim())) {
      body.push(lines[++i].replace(/<[^>]*>/g, ''));
    }
    if (body.length) cues.push({ text: body.join(' '), source, start, end });
  }
  return cues.length ? cues : lines.map(line => ({ text: line, source }));
}

function scanCopy(parts) {
  const findings = [];
  const seen = new Set();
  for (const part of parts) {
    const copy = part.text.normalize('NFKC').trim();
    for (const [category, severity, pattern, suggestion] of copyRules) {
      const match = pattern.exec(copy);
      if (!match) continue;
      const excerpt = copy.slice(Math.max(0, match.index - 34), match.index + match[0].length + 52);
      const key = JSON.stringify([category, part.source, part.start, excerpt]);
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({ category, severity, evidence: match[0], excerpt, suggestion, source: part.source, start: part.start, end: part.end });
      if (findings.length === 100) return findings;
    }
  }
  return findings;
}

function readRejection(note) {
  if (!note) return [];
  const matches = rejectionRules
    .filter(([pattern]) => pattern.test(note))
    .map(([, category, suggestion]) => ({ category, suggestion }));
  return matches.length ? matches : [{ category: '需核对平台原文', suggestion: '打开审核建议，按具体素材和违规详情逐项核对。' }];
}

async function inspectVideo(root, file) {
  if (!file) return { state: 'skipped', message: '未选视频，仅检查已提供的文字。', subtitles: [] };
  if (typeof file !== 'string' || !path.isAbsolute(file) || !VIDEO.test(file)) {
    return { state: 'unreadable', message: '请选择本地视频文件。', subtitles: [] };
  }
  const ffprobe = path.join(root, 'runtime', 'ffprobe.exe');
  const ffmpeg = path.join(root, 'runtime', 'ffmpeg.exe');
  let inspected, meta;
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new Error('所选路径不是视频文件');
    const raw = await run(ffprobe, ['-v', 'error', '-protocol_whitelist', 'file', '-show_format', '-show_streams', '-of', 'json', file], { signal: AbortSignal.timeout(12000) });
    meta = JSON.parse(raw);
    inspected = inspectMedia(meta, stat.size);
  } catch {
    return { state: 'unreadable', message: '未能读取视频规格，请检查文件是否仍在原位置、是否损坏或正在被写入。', subtitles: [] };
  }

  const subtitles = [];
  let subtitleNote = '未检测到可提取的内嵌文字字幕';
  const tracks = (meta.streams || []).filter(stream => stream.codec_type === 'subtitle' && SUBTITLE_CODECS.has(stream.codec_name) && Number.isInteger(stream.index));
  if (tracks.length) {
    try {
      const text = await run(ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file', '-i', file, '-map', '0:' + tracks[0].index, '-t', '300', '-f', 'srt', 'pipe:1'], { signal: AbortSignal.timeout(8000) });
      if (text.trim()) subtitles.push(...parseCopy(text.slice(0, COPY_LIMIT), '内嵌字幕'));
      subtitleNote = subtitles.length ? (tracks.length > 1 ? '已读取首条文字字幕轨（前 5 分钟）' : '已读取内嵌文字字幕（前 5 分钟）') : '内嵌文字字幕没有可读内容';
    } catch {
      subtitleNote = '内嵌文字字幕读取失败，可手动导入字幕';
    }
  }
  return { state: 'checked', subtitleNote, subtitles, ...inspected };
}

function field(value, limit) {
  if (typeof value !== 'string') return '';
  if (value.length > limit) throw new Error('文字超出长度限制，请分段检查。');
  return value.trim();
}

async function reviewMaterial(root, data = {}) {
  const title = field(data.title, 1000);
  const copy = field(data.copy, COPY_LIMIT);
  const rejection = field(data.rejection, 10000);
  const { subtitles, ...video } = await inspectVideo(root, data.file);
  const parts = [{ source: '标题', text: title }, ...parseCopy(copy, '文案或导入字幕'), ...subtitles];
  return {
    video,
    findings: scanCopy(parts),
    rejection: readRejection(rejection),
    coverage: { title: !!title, copy: !!copy, embedded: subtitles.length > 0 },
    manual: [
      '对照商品页核对商品、规格、到手价和活动条件。',
      '回看画面与口播，检查烧录字幕、宣传对比、授权与资质。',
    ],
  };
}

module.exports = { reviewMaterial };

