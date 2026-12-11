'use strict';
const $ = id => document.getElementById(id);
const token = location.hash.slice(1) || sessionStorage.getItem('tool-token');
history.replaceState(null, '', location.pathname);
let items = [];
const selected = new Set();
let pending = false;

async function request(change) {
  const options = {headers: {'X-Tool-Token': token || ''}};
  if (change) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(change);
  }
  const response = await fetch('/api/compass/selection', options);
  const result = await response.json();
  if (!response.ok) throw Error(result.error || '清单读取失败');
  return result;
}

function visible() {
  const term = $('search').value.trim().toLowerCase();
  const category = $('filterCategory').value;
  return items.filter(item => (!category || item.category === category)
    && (!term || (item.url + ' ' + (item.title || '') + ' ' + (item.category || '')).toLowerCase().includes(term)));
}

function controls() {
  const scoped = visible();
  const checked = scoped.filter(item => selected.has(item.url)).length;
  $('all').checked = checked > 0 && checked === scoped.length;
  $('all').indeterminate = checked > 0 && checked < scoped.length;
  $('all').disabled = pending || !scoped.length;
  $('count').textContent = items.length + ' 条 · 已选 ' + selected.size + ' 条';
  for (const id of ['copy', 'remove', 'stage']) $(id).disabled = pending || !selected.size;
  $('stage').hidden = window.self === window.top;
  $('add').disabled = pending;
}

function render() {
  const rows = visible();
  $('list').replaceChildren();
  for (const item of rows) {
    const row = document.createElement('article');
    row.className = 'compass-item';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = selected.has(item.url);
    box.setAttribute('aria-label', item.title || item.url);
    box.onchange = () => {
      if (box.checked) selected.add(item.url);
      else selected.delete(item.url);
      controls();
    };
    const desc = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = item.title || '抖音作品';
    const address = document.createElement('small');
    address.textContent = item.url;
    if (item.category) {
      const category = document.createElement('span');
      category.className = 'compass-category';
      category.textContent = item.category;
      desc.append(title, category, address);
    } else desc.append(title, address);
    const link = document.createElement('a');
    link.href = item.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = '打开原视频 ↗';
    row.append(box, desc, link);
    $('list').append(row);
  }
  if (!rows.length) {
    const label = document.createElement('p');
    label.className = 'empty';
    label.textContent = items.length ? '没有匹配的作品。' : '还没有选品记录。';
    $('list').append(label);
  }
  controls();
}

function say(message) { $('notice').textContent = message; }

async function load(change) {
  if (pending) return;
  pending = true;
  controls();
  try {
    const result = await request(change);
    items = result.items;
    const filter = $('filterCategory');
    const previous = filter.value;
    const categories = [...new Set(items.map(item => item.category).filter(Boolean))];
    filter.replaceChildren(new Option('全部类目', ''), ...categories.map(category => new Option(category, category)));
    if (categories.includes(previous)) filter.value = previous;
    const known = new Set(items.map(item => item.url));
    for (const url of selected) if (!known.has(url)) selected.delete(url);
    if (change?.action === 'import') {
      $('paste').value = '';
      say(result.added ? '已加入 ' + result.added + ' 条。' : '这些链接已在清单中。');
    } else if (change?.action === 'remove') say('已移除所选记录。');
  } catch (error) { say(error.message); }
  finally { pending = false; render(); }
}

$('search').oninput = $('filterCategory').onchange = render;
$('all').onchange = () => {
  for (const item of visible()) {
    if ($('all').checked) selected.add(item.url);
    else selected.delete(item.url);
  }
  render();
};
$('add').onclick = () => void load({action: 'import', text: $('paste').value, category: $('category').value});
$('clipboard').onclick = async () => {
  try {
    $('paste').value = [$('paste').value.trim(), (await navigator.clipboard.readText()).trim()].filter(Boolean).join('\n');
  } catch { say('请在输入框按 Ctrl+V 粘贴。'); }
  $('paste').focus();
};
const selectedUrls = () => items.filter(item => selected.has(item.url)).map(item => item.url);
$('copy').onclick = async () => {
  const urls = selectedUrls();
  try {
    await navigator.clipboard.writeText(urls.join('\n'));
    say('已复制 ' + urls.length + ' 条链接。');
  } catch {
    $('paste').value = urls.join('\n');
    $('paste').select();
    say('已选中要复制的链接，请按 Ctrl+C。');
  }
};
$('remove').onclick = () => void load({action: 'remove', urls: selectedUrls()});
$('stage').onclick = async () => {
  try { await parent.yidaobujianStageSourceLinks(selectedUrls()); }
  catch (error) { say(error.message); }
};
void load();
