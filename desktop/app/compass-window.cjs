'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');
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
    const directory = path.resolve(this.root, '..', 'browser-extension');
    if (!fs.existsSync(path.join(directory, 'manifest.json'))) throw Error('插件目录缺失，请保留完整项目目录');
    return [directory];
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
      // Only our bundled MV3 extension is loaded; no private or quota-changing components.
      // Edge versions may reject command-line loading. The ordinary extension install remains available.
      const workers = ctx.serviceWorkers().filter(worker => worker.url().startsWith('chrome-extension://'));
      if (!workers.length) console.warn('如罗盘未显示插件，请按 README 在 Edge 中手动加载 browser-extension。');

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
    return {ok: true, url, message: '罗盘窗口已打开；插件未出现时请按使用说明手动加载。'};
  }

  async close(permanent = true) {
    this.closing = true;
    try { await this.opening?.catch(() => {}); await this.ctx?.close(); }
    finally { if (!permanent) this.closing = false; }
  }
}

module.exports = {CompassWindow};
