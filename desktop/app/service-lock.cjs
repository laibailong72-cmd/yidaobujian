'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

function ownsProcess(record, file) {
  if (!alive(record.pid)) return false;
  if (record.pid === process.pid || process.platform !== 'win32') return true;

  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = [
    '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
    'try { $owner = Get-Process -Id ' + record.pid + ' -ErrorAction Stop } catch { if ($_.FullyQualifiedErrorId -like "NoProcessFoundForGivenId,*") { exit 3 }; exit 4 }',
    '$started = $null; try { $started = ([DateTimeOffset]$owner.StartTime).ToUnixTimeMilliseconds() } catch {}',
    '@{name=$owner.ProcessName;started=$started} | ConvertTo-Json -Compress',
  ].join('\n');
  const result = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5000,
  });

  if (result.status === 3) return false;
  if (result.status !== 0) return true;

  let owner;
  try {
    owner = JSON.parse(result.stdout);
  } catch {
    return true;
  }
  const executableName = path.basename(process.execPath, path.extname(process.execPath));
  if (typeof owner.name === 'string' && owner.name.toLowerCase() !== executableName.toLowerCase()) return false;

  const created = Date.parse(record.created);
  // Older service records lack a timestamp. Allow for filesystem timestamp rounding.
  const latestStart = Number.isFinite(created) ? created : (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) + 2000;
  return !Number.isFinite(owner.started) || owner.started <= latestStart;
}

function read(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw Error('后台状态文件无法读取，请先关闭旧后台再启动');
  }
}

function running() {
  const error = Error('yidaobujian 后台已经运行，请使用现有窗口，不要重复启动后台');
  error.code = 'YIDAOBUJIAN_ALREADY_RUNNING';
  return error;
}

function acquire(cache) {
  fs.mkdirSync(cache, { recursive: true });
  const file = path.join(cache, 'service.lock');
  const infoPath = path.join(cache, 'service.json');
  const info = read(infoPath);
  if (info && info.pid !== process.pid && ownsProcess(info, infoPath)) throw running();

  const record = { pid: process.pid, nonce: crypto.randomUUID(), created: new Date().toISOString() };
  let handle;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      handle = fs.openSync(file, 'wx');
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const old = read(file);
      if (old && ownsProcess(old, file)) throw running();
      if (attempt || !old) throw Error('后台锁正在变化，请稍后启动');
      if (read(file)?.nonce !== old.nonce) throw running();
      fs.unlinkSync(file);
    }
  }
  if (handle === undefined) throw running();
  try {
    fs.writeFileSync(handle, JSON.stringify(record));
  } finally {
    fs.closeSync(handle);
  }
  return {
    release() {
      const current = read(file);
      if (current?.pid === record.pid && current.nonce === record.nonce) fs.unlinkSync(file);
    },
  };
}

function removeInfo(cache, pid) {
  const file = path.join(cache, 'service.json');
  if (read(file)?.pid === pid) fs.unlinkSync(file);
}

module.exports = { acquire, removeInfo, alive };
