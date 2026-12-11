'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('../runtime/qianchuan-browser/package');
const {edgePath} = require('./browser.cjs');
const origin = 'https://compass.jinritemai.com';

class CompassWindow {
  constructor(root) {
    this.root = root;
    this.ctx = null;
    this.page = null;
    this.opening = null;
    this.closing = false;
  }

  extensionPaths() {
    return ['compass-categories', 'compass-video-jump'].map(name => {
      const directory = path.join(this.root, 'extensions', name);
      const manifestFile = path.join(directory, 'manifest.json');
      if (!fs.existsSync(manifestFile)) throw Error('罗盘组件不完整，请重新安装完整的 一刀不剪。');
      const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
      const scripts = [
        manifest.background?.service_worker,
        manifest.action?.default_popup,
        ...(manifest.content_scripts || []).flatMap(script => [...(script.js || []), ...(script.css || [])]),
        ...(manifest.declarative_net_request?.rule_resources || []).map(rule => rule.path),
      ].filter(Boolean);
      if (name === 'compass-video-jump') scripts.push('background.js', 'yidaobujian-tabs.js', 'yidaobujian-background.js', 'yidaobujian-main-registration.js', ...JSON.parse(fs.readFileSync(path.join(directory, 'yidaobujian-main-scripts.json'), 'utf8')).flatMap(item => item.js));
      for (const file of scripts) {
        const resolved = path.resolve(directory, file);
        if (!resolved.startsWith(directory + path.sep) || !fs.statSync(resolved, {throwIfNoEntry: false})?.isFile()) {
          throw Error('罗盘组件缺少文件：' + file);
        }
      }
      return directory;
    });
  }

  open(board = 'product') {
    if (this.closing) return Promise.reject(Error('一刀不剪 正在退出，请重新打开后使用。'));
    if (!['product', 'video'].includes(board)) return Promise.reject(Error('不支持此罗盘榜单。'));
    if (this.opening) return this.opening;
    this.opening = this.show(board).finally(() => { this.opening = null; });
    return this.opening;
  }

  async show(board) {
    const url = origin + '/shop/chance/rank-' + board;
    if (!this.ctx) {
      const executable = edgePath();
      if (!executable) throw Error('未找到 Microsoft Edge，请先安装 Edge。');
      const extensions = this.extensionPaths();
      const profile = path.join(this.root, 'cache', 'compass-profile');
      const downloads = path.join(this.root, 'outputs', '罗盘选品');
      fs.mkdirSync(downloads, {recursive: true});
      const ctx = await chromium.launchPersistentContext(profile, {
        executablePath: executable,
        headless: false,
        viewport: null,
        downloadsPath: downloads,
        ignoreDefaultArgs: ['--disable-extensions'],
        args: [
          // A normal window supports background tabs; app windows steal focus on first video.
          '--start-maximized',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-extensions-except=' + extensions.join(','),
          '--load-extension=' + extensions.join(','),
        ],
        env: {...process.env, TEMP: path.join(this.root, 'cache'), TMP: path.join(this.root, 'cache')},
        timeout: 40000,
      });
      this.ctx = ctx;
      ctx.on('close', () => {
        if (this.ctx === ctx) { this.ctx = null; this.page = null; }
      });
      this.page = ctx.pages().find(page => page.url().startsWith(origin)) || ctx.pages()[0] || await ctx.newPage();
      if (!this.page.url().startsWith(origin)) await this.page.goto(url, {waitUntil: 'domcontentloaded', timeout: 30000});
      let manifests = [];
      const ready = () => manifests.includes('抖店罗盘隐藏类目解锁') && manifests.some(name => name.trim() === '大富豪短视频跳转');
      for (let attempt = 0; attempt < 100; attempt++) {
        const workers = ctx.serviceWorkers().filter(worker => worker.url().startsWith('chrome-extension://'));
        manifests = await Promise.all(workers.map(worker => worker.evaluate(() => chrome.runtime.getManifest().name).catch(() => '')));
        if (ready()) break;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      if (!ready()) {
        await ctx.close();
        throw Error('浏览器未能加载选品插件（' + (manifests.join('、') || '未启动') + '），请关闭独立罗盘窗口后重试。');
      }
      const jumpWorker = ctx.serviceWorkers().find(worker => worker.url().includes('/yidaobujian-compat-background.js'));
      const registration = jumpWorker && await jumpWorker.evaluate(async () => await self.yidaobujianMainReady).catch(() => null);
      if (!registration?.ok) {
        await ctx.close();
        throw Error('视频跳转组件未能启动，请更新 Microsoft Edge 后重试。');
      }
      const injected = () => this.page.evaluate(() => window.__yidaobujianMainBridgeReady === true).catch(() => false);
      if (!await injected()) {
        await this.page.reload({waitUntil: 'domcontentloaded', timeout: 30000});
        await this.page.waitForFunction(() => window.__yidaobujianMainBridgeReady === true, null, {timeout: 10000});
      }
    } else {
      if (!this.page || this.page.isClosed()) {
        this.page = this.ctx.pages().find(page => page.url().startsWith(origin)) || await this.ctx.newPage();
      }
      if (!this.page.url().startsWith(origin + '/shop/chance/rank-' + board)) {
        await this.page.goto(url, {waitUntil: 'domcontentloaded', timeout: 30000});
      }
    }
    await this.page.bringToFront();
    const cdp = await this.ctx.newCDPSession(this.page);
    try {
      const {windowId} = await cdp.send('Browser.getWindowForTarget');
      await cdp.send('Browser.setWindowBounds', {windowId, bounds: {windowState: 'maximized'}});
    } finally { await cdp.detach(); }
    return {ok: true, url, message: '独立罗盘窗口已打开，全类目和视频跳转组件已加载。'};
  }

  async close(permanent = true) {
    this.closing = true;
    try { await this.opening?.catch(() => {}); await this.ctx?.close(); }
    finally { if (!permanent) this.closing = false; }
  }
}

module.exports = {CompassWindow};
