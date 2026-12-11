'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

function normalizeLink(raw) {
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return '';
    if (url.hostname === 'v.douyin.com' && /^\/[a-z0-9]+\/?$/i.test(url.pathname)) {
      return 'https://v.douyin.com/' + url.pathname.split('/')[1] + '/';
    }
    if (!['www.douyin.com', 'douyin.com', 'www.iesdouyin.com'].includes(url.hostname)) return '';
    const id = url.pathname.match(/^\/(?:share\/)?video\/([1-9]\d{18})\/?$/)?.[1]
      || (url.pathname === '/' ? url.searchParams.get('modal_id') : '');
    return /^[1-9]\d{18}$/.test(id || '') ? 'https://www.douyin.com/video/' + id : '';
  } catch { return ''; }
}

function update(work, data) {
  const current = read(work);
  let items;
  let added = 0;
  if (data.action === 'import') {
    if (typeof data.text !== 'string' || data.text.length > 150000) throw Error('清单过长，请分批导入。');
    const category = typeof data.category === 'string' ? data.category.trim().slice(0, 80) : '';
    const found = new Map();
    for (const line of data.text.split(/\r?\n/)) {
      for (const match of line.matchAll(/https?:\/\/[^\s<>"，。！？、；）】]+/gi)) {
        const url = normalizeLink(match[0].replace(/[.,;!?)}\]]+$/, ''));
        if (!url || found.has(url)) continue;
        const title = line.includes('\t') ? line.split('\t')[0].trim().slice(0, 180) : '';
        found.set(url, {url, title, category, addedAt: new Date().toISOString()});
      }
    }
    if (!found.size) throw Error('请粘贴罗盘复制的链接或抖音作品分享文本。');
    const known = new Map(current.map(item => [item.url, item]));
    const newItems = [];
    for (const item of found.values()) {
      const prior = known.get(item.url);
      if (!prior) newItems.push(item);
      else {
        if (!prior.title && item.title) prior.title = item.title;
        if (!prior.category && item.category) prior.category = item.category;
      }
    }
    if (current.length + newItems.length > 1000) throw Error('选品清单最多保存 1000 条，请先移除不用的作品。');
    items = [...newItems, ...current];
    added = newItems.length;
  } else if (data.action === 'remove') {
    if (!Array.isArray(data.urls) || data.urls.length > 1000) throw Error('请选择要移除的作品。');
    const urls = new Set(data.urls);
    items = current.filter(item => !urls.has(item.url));
  } else {
    throw Error('不支持此选品操作。');
  }
  const file = path.join(work, 'compass-selection.json');
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, JSON.stringify(items, null, 2), {flag: 'wx'});
    fs.renameSync(temp, file);
  } finally { fs.rmSync(temp, {force: true}); }
  return {items, added};
}

function read(work) {
  try {
    const items = JSON.parse(fs.readFileSync(path.join(work, 'compass-selection.json'), 'utf8'));
    if (!Array.isArray(items)) throw Error('选品记录格式有误。');
    return items.filter(item => typeof item?.url === 'string' && item.url && normalizeLink(item.url) === item.url);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

module.exports = {normalizeLink, read, update};
