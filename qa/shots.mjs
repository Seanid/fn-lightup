// 截图与多尺寸适配检查（需先启动本地预览服务：node app/server/server.js）
// 环境变量：
//   BASE_URL    预览地址，默认 http://localhost:3110
//   CHROME_PATH 浏览器可执行文件路径（默认自动探测 Chrome / Edge）
//   OUT_DIR     截图输出目录，默认 qa/.out
// 用法：cd qa && npm i puppeteer-core && node shots.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL = process.env.BASE_URL || 'http://localhost:3110';
const OUT = process.env.OUT_DIR || path.join(here, '.out');
const CHROME = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((p) => fs.existsSync(p));
if (!CHROME) {
  console.error('未找到 Chrome，请设置环境变量 CHROME_PATH 指向浏览器可执行文件');
  process.exit(2);
}
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--window-size=1500,1100'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function open(w, h, dpr = 1) {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr });
  await page.goto(BASE_URL + '/', { waitUntil: 'load' });
  await sleep(700);
  return page;
}
const out = (n) => path.join(OUT, n);

// 手机：首页 / 面板+下拉 / 我的
let p = await open(390, 844, 2);
await p.screenshot({ path: out('m-home.png') });
await p.click('.map-svg .prov[data-ad="510000"]'); await sleep(700);
await p.click('[data-act="dd"]'); await sleep(600);
await p.screenshot({ path: out('m-sheet.png') });
await p.click('.light-sheet .sh-actions [data-act="close"]'); await sleep(600);
await p.click('.nav .tab[data-act="me"]'); await sleep(700);
await p.screenshot({ path: out('m-me.png') });
await p.close();

// PC：首页 / 抽屉
p = await open(1280, 800, 1);
console.log('1280x800', await p.evaluate(() => ({
  sw: document.documentElement.scrollWidth,
  sh: document.documentElement.scrollHeight,
  iw: innerWidth,
  ih: innerHeight,
  stage: (() => { const r = document.querySelector('.map-stage').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })(),
  card: (() => { const r = document.querySelector('.mapcard').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })(),
})));
await p.screenshot({ path: out('d-home.png') });
await p.click('.pchip[data-pick="430000"]'); await sleep(800);
await p.click('[data-act="toggle"]'); await sleep(400);
await p.click('[data-act="dd"]'); await sleep(600);
await p.screenshot({ path: out('d-drawer.png') });
await p.close();

// 不同窗口尺寸的适配检查：无横向溢出、地图舞台不超出卡片
for (const [w, h] of [[1024, 600], [1024, 768], [1440, 900], [1920, 1080], [900, 700], [768, 1024], [360, 640]]) {
  const q = await open(w, h, 1);
  const info = await q.evaluate(() => {
    const st = document.querySelector('.map-stage').getBoundingClientRect();
    const c = document.querySelector('.mapcard').getBoundingClientRect();
    return {
      sw: document.documentElement.scrollWidth,
      sh: document.documentElement.scrollHeight,
      wide: matchMedia('(min-width: 1024px)').matches,
      stage: [Math.round(st.width), Math.round(st.height)],
      fits: st.left >= c.left - 1 && st.right <= c.right + 1 && st.bottom <= c.bottom + 1 && st.top >= c.top - 1,
      ok: document.documentElement.scrollWidth <= innerWidth,
    };
  });
  console.log(w + 'x' + h, JSON.stringify(info));
  await q.close();
}
await browser.close();
console.log('截图已输出到 ' + OUT);
