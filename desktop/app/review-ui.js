'use strict';

const $ = id => document.getElementById(id);
const token = location.hash.slice(1) || sessionStorage.getItem('tool-token') || '';
history.replaceState(null, '', '/review');

const maxFiles = 30;
const fields = ['title', 'copy', 'rejection'];
const draft = { name: '独立文案', file: '' };
let items = [];
let current = draft;
let busy = false;
let picking = false;
let previewRequest = 0;
let previewLoaded = false;
let previewOpening = false;
let seekTime;

async function api(route, body) {
  const response = await fetch(route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Tool-Token': token },
    body: JSON.stringify(body),
  });
  if (response.status === 403) throw new Error('请从启动文件重新打开 yidaobujian。');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '本地服务未能完成操作');
  return data;
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function setStatus(message) {
  $('status').textContent = message;
}

function hasInput(item) {
  return !!(item.file || fields.some(key => item[key]?.trim()));
}

function labelFor(item) {
  if (item.running) return '检查中';
  if (item.error || item.report?.video.state === 'unreadable') return '读取失败';
  if (!item.report) return '待检查';
  const count = item.report.findings.length + (item.report.video.errors?.length || 0);
  return count ? count + ' 项待核对' : '已检查';
}

function updateList() {
  $('count').textContent = items.length + ' 条视频';
  const list = $('items');
  list.replaceChildren();
  for (const item of [draft, ...items]) {
    const row = node('li');
    const button = node('button');
    button.type = 'button';
    button.title = item.file || item.name;
    button.setAttribute('aria-pressed', String(current === item));
    button.append(node('span', item.name, 'filename'), node('span', labelFor(item), 'review-state'));
    button.onclick = () => select(item);
    row.append(button);
    list.append(row);
  }
}

function updateButtons() {
  $('pick').disabled = busy || picking || items.length >= maxFiles;
  $('folder').disabled = $('pick').disabled;
  $('remove').disabled = busy || picking || !current.file;
  for (const key of [...fields, 'importCopy']) $(key).disabled = busy || picking;
  $('check').disabled = busy || picking || !hasInput(current);
  $('batch').disabled = busy || picking || !items.length;
  $('save').disabled = !current.report;
}

function select(item) {
  if (current !== item) resetPreview();
  current = item;
  for (const key of fields) $(key).value = item[key] || '';
  $('currentFile').textContent = item.file || '独立文案 · 可直接检查标题、口播稿或字幕';
  $('preview').hidden = !item.file;
  updateList();
  renderReport();
  updateButtons();
}

function resetPreview() {
  previewRequest++;
  previewLoaded = false;
  previewOpening = false;
  seekTime = undefined;
  $('preview').open = false;
  const player = $('player');
  player.removeAttribute('src');
  player.load();
  player.hidden = true;
  $('previewNote').textContent = '';
}

async function loadPreview(time) {
  if (!current.file) return;
  if (Number.isFinite(time)) seekTime = time;
  $('preview').open = true;
  const player = $('player');
  if (previewLoaded) {
    if (player.readyState > 0 && Number.isFinite(seekTime)) {
      player.currentTime = Math.min(seekTime, player.duration || seekTime);
      seekTime = undefined;
    }
    return;
  }

  if (previewOpening) return;
  previewOpening = true;
  const request = ++previewRequest;
  $('previewNote').textContent = '正在打开视频…';
  try {
    const result = await api('/api/studio/preview', { file: current.file });
    if (request !== previewRequest) return;
    previewLoaded = true;
    player.src = '/api/studio/media?id=' + encodeURIComponent(result.id) + '&token=' + encodeURIComponent(token);
    player.hidden = false;
    $('previewNote').textContent = '';
  } catch (error) {
    if (request === previewRequest) $('previewNote').textContent = error.message;
  } finally {
    if (request === previewRequest) previewOpening = false;
  }
}

function timeLabel(time) {
  const seconds = Math.floor(time);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') + '.' + String(Math.round(time * 1000) % 1000).padStart(3, '0');
}

function measured(video) {
  return [
    video.width && video.height && video.width + '×' + video.height,
    Number.isFinite(video.duration) && video.duration.toFixed(2) + ' 秒',
    Number.isFinite(video.bitrate) && Math.round(video.bitrate / 1000) + ' kbps',
    Number.isFinite(video.bytes) && (video.bytes / 1_000_000).toFixed(1) + ' MB',
    video.codec,
  ].filter(Boolean).join(' · ');
}

function section(root, title) {
  const box = node('section', '', 'review-block');
  box.append(node('h3', title));
  root.append(box);
  return box;
}

function bulletList(box, lines) {
  if (!lines.length) return;
  const list = node('ul');
  for (const line of lines) list.append(node('li', line));
  box.append(list);
}

function renderReport() {
  const box = $('report');
  box.replaceChildren();
  const report = current.report;
  $('empty').hidden = !!report;
  if (!report) {
    $('empty').textContent = current.running ? '正在检查当前项…' : current.error || '选择视频或输入文字后开始检查。';
    return;
  }

  const { video, findings, rejection, coverage, manual } = report;
  const spec = section(box, '视频规格');
  if (video.state === 'checked') {
    const errors = video.errors || [];
    const warnings = video.warnings || [];
    const specStatus = errors.length ? errors.length + ' 项规格不符' : warnings.length ? '规格有待核对' : '符合本地规格';
    spec.append(node('span', specStatus, 'review-badge ' + (errors.length || warnings.length ? 'issue' : 'ok')));
    const detail = measured(video);
    if (detail) spec.append(node('p', detail, 'hint'));
    bulletList(spec, [...errors.map(issue => issue.reason + '。' + issue.suggestion), ...warnings]);
    if (video.subtitleNote) spec.append(node('p', video.subtitleNote, 'hint'));
  } else {
    spec.append(node('p', video.message));
  }

  const copy = section(box, '宣传文字');
  const channels = [coverage.title && '标题', coverage.copy && '文案或导入字幕', coverage.embedded && '内嵌字幕'].filter(Boolean);
  copy.append(node('p', channels.length ? channels.join('、') + ' · ' + (findings.length ? findings.length + ' 项需核对' : '未命中本地规则') : '未提供可检查的文字。可导入字幕或粘贴口播稿。', 'hint'));
  for (const finding of findings) {
    const row = node('article', '', 'review-finding');
    const timing = Number.isFinite(finding.start) ? ' · ' + timeLabel(finding.start) + '–' + timeLabel(finding.end) : '';
    row.append(
      node('span', finding.severity + ' · ' + finding.category, 'review-badge issue'),
      node('p', finding.source + timing, 'hint'),
      node('p', '“' + finding.excerpt + '”', 'evidence'),
      node('p', finding.suggestion)
    );
    if (timing && current.file) {
      const actions = node('div', '', 'review-actions');
      const jump = node('button', '定位到 ' + timeLabel(finding.start));
      jump.type = 'button';
      jump.onclick = () => { void loadPreview(finding.start); $('preview').scrollIntoView({ block: 'nearest' }); };
      actions.append(jump);
      row.append(actions);
    }
    copy.append(row);
  }

  if (rejection.length) {
    const note = section(box, '审核意见整改方向');
    bulletList(note, rejection.map(issue => issue.category + ' · ' + issue.suggestion));
  }
  bulletList(section(box, '人工复核'), manual);
}

async function chooseFiles(kind) {
  if (busy || picking) return;
  picking = true;
  updateButtons();
  try {
    const { files } = await api('/api/studio/pick', { kind });
    const known = new Set(items.map(item => item.file.toLowerCase()));
    const added = [];
    let overflow = 0;
    for (const file of files) {
      const key = file.toLowerCase();
      if (known.has(key)) continue;
      known.add(key);
      if (items.length >= maxFiles) { overflow++; continue; }
      const item = { file, name: file.split(/[\\/]/).at(-1) };
      items.push(item);
      added.push(item);
    }
    if (added.length) select(added[0]);
    if (files.length) setStatus('已加入 ' + added.length + ' 条视频' + (overflow ? '，另有 ' + overflow + ' 条超过本批上限' : '') + '。');
  } catch (error) {
    setStatus(error.message);
  } finally {
    picking = false;
    updateButtons();
  }
}

async function checkItems(batch) {
  if (busy || picking || !batch.length || !batch.every(hasInput)) return;
  busy = true;
  updateButtons();
  try {
    for (const [index, item] of batch.entries()) {
      item.running = true;
      item.report = null;
      item.error = '';
      setStatus('正在检查 ' + (index + 1) + '/' + batch.length + ' · ' + item.name);
      updateList();
      renderReport();
      updateButtons();
      try {
        item.report = await api('/api/review/check', { file: item.file, title: item.title, copy: item.copy, rejection: item.rejection });
      } catch (error) {
        item.error = error.message;
        if (item.error.includes('重新打开 yidaobujian')) break;
      } finally {
        item.running = false;
      }
    }
    const checked = batch.filter(item => item.report && item.report.video.state !== 'unreadable').length;
    const errors = batch.filter(item => item.error || item.report?.video.state === 'unreadable').length;
    setStatus('已检查 ' + checked + ' 项' + (errors ? ' · ' + errors + ' 项读取失败' : '') + '。');
  } finally {
    busy = false;
    updateList();
    renderReport();
    updateButtons();
  }
}

function exportReport() {
  const { report, name, file } = current;
  if (!report) return;
  const { video, findings, rejection, coverage, manual } = report;
  const content = [
    'yidaobujian 素材预审', name, file, '', '视频规格', measured(video), video.message, video.subtitleNote,
    ...(video.errors || []).map(issue => issue.reason + '。' + issue.suggestion),
    ...(video.warnings || []), '', '宣传文字',
    '标题 ' + (coverage.title ? '已检查' : '未提供') + ' · 文案/字幕 ' + (coverage.copy ? '已检查' : '未提供') + ' · 内嵌字幕 ' + (coverage.embedded ? '已检查' : '未读取'),
    ...(findings.length ? findings.flatMap(f => [
      f.severity + ' · ' + f.category + ' · ' + f.source + (Number.isFinite(f.start) ? ' ' + timeLabel(f.start) + '–' + timeLabel(f.end) : ''),
      '“' + f.excerpt + '”', f.suggestion,
    ]) : ['文字检查未命中规则。']),
    ...(rejection.length ? ['', '审核意见整改方向', ...rejection.map(issue => issue.category + ' · ' + issue.suggestion)] : []),
    '', '人工复核', ...manual, '', '审核以平台结果为准。',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name.replace(/\.[^.]+$/, '').slice(0, 90) + '-素材预审.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

for (const key of fields) $(key).addEventListener('input', event => {
  current[key] = event.target.value;
  current.report = null;
  current.error = '';
  updateList();
  renderReport();
  updateButtons();
});

$('pick').onclick = () => void chooseFiles('videos');
$('folder').onclick = () => void chooseFiles('folder');
$('remove').onclick = () => {
  const index = items.indexOf(current);
  if (index < 0) return;
  items.splice(index, 1);
  select(items[index] || items.at(-1) || draft);
};
$('importCopy').onclick = async () => {
  if (busy || picking) return;
  const item = current;
  picking = true;
  updateButtons();
  try {
    const picked = await api('/api/studio/pick', {kind:'text'});
    if (!picked.files.length) return;
    const bytes = Uint8Array.from(atob(picked.textData), value => value.charCodeAt(0));
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    let text;
    try { text = new TextDecoder(encoding, {fatal:true}).decode(bytes); }
    catch { throw Error('请将字幕另存为 UTF-8 后重新导入。'); }
    if (text.length > 100_000) throw Error('字幕文字过长，请分段导入。');
    if (item !== current || busy) return;
    $('copy').value = text;
    $('copy').dispatchEvent(new Event('input'));
    setStatus('已导入 ' + picked.files[0].split(/[\\/]/).at(-1) + '。');
  } catch (error) {
    setStatus(error.message);
  } finally {
    picking = false;
    updateButtons();
  }
};
$('preview').ontoggle = () => { if ($('preview').open && !previewLoaded) void loadPreview(); };
$('player').onloadedmetadata = () => {
  if (Number.isFinite(seekTime)) void loadPreview(seekTime);
};
$('player').onerror = () => {
  if ($('player').hasAttribute('src')) $('previewNote').textContent = '当前浏览器无法播放这个编码，请用本地播放器核对时间点。';
};
$('check').onclick = () => void checkItems([current]);
$('batch').onclick = () => void checkItems([...items]);
$('save').onclick = exportReport;
select(draft);
