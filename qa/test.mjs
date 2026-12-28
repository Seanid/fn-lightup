// 点亮中国（fn-lightup）端到端测试
// 覆盖：后端 API（身份头 / 校验规范化 / 用户隔离 / 静态资源 / 网关前缀）+ 手机/PC 浏览器交互 + 双用户隔离
// 运行：cd qa && npm i puppeteer-core && node test.mjs（需本机 Chrome/Edge，可用 CHROME_PATH 指定）
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const fpkRoot = path.resolve(here, '..');
const PORT = 3211;
const DATA_DIR = path.join(fpkRoot, '.test-data');
const BASE = 'http://localhost:' + PORT;
const GW = BASE + '/app/fn-lightup';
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
const CATALOG = JSON.parse(fs.readFileSync(path.join(fpkRoot, 'app', 'server', 'catalog.json'), 'utf8'));

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail ? '=> ' + detail : ''); }
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// 清理测试数据
fs.rmSync(DATA_DIR, { recursive: true, force: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const server = spawn(process.execPath, ['app/server/server.js'], {
  cwd: fpkRoot,
  env: { ...process.env, PORT: String(PORT), DATA_DIR, UI_DIR: path.join(fpkRoot, 'app', 'ui'), DEV_TRUST_HEADERS: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', d => { serverLog += d.toString(); });
server.stderr.on('data', d => { serverLog += d.toString(); });

async function waitServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(BASE + '/health');
      if (r.ok) return;
    } catch (e) { /* 继续等待 */ }
    await sleep(150);
  }
  throw new Error('服务未启动: ' + serverLog);
}

const H = (uid, name, admin) => {
  const h = {};
  if (uid !== undefined && uid !== null) h['X-Trim-Userid'] = String(uid);
  if (name !== undefined) h['X-Trim-Username'] = name;
  if (admin) h['X-Trim-Isadmin'] = 'true';
  return h;
};
const jfetch = async (url, opt = {}) => {
  const r = await fetch(url, opt);
  let body = null;
  try { body = await r.json(); } catch (e) { /* 非 JSON */ }
  return { status: r.status, body, headers: r.headers };
};
const putRecord = (uid, name, body, extraHeaders = {}) => jfetch(GW + '/api/lightup', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', ...H(uid, name), ...extraHeaders },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

/* ======================= 1. API ======================= */
await waitServer();
ok('服务启动 /health = OK', (await (await fetch(BASE + '/health')).text()) === 'OK');

let r = await jfetch(BASE + '/api/me');
ok('无身份头访问 /api/me → 401', r.status === 401 && !!r.body.error, r.status + ' ' + JSON.stringify(r.body));

r = await jfetch(BASE + '/api/me', { headers: H('1000', 'alice') });
ok('网关身份头：uid/username/source 正确', r.status === 200 && r.body.user.uid === '1000' && r.body.user.username === 'alice' && r.body.user.source === 'gateway' && r.body.user.isAdmin === false, JSON.stringify(r.body));

r = await jfetch(BASE + '/api/me', { headers: H('1000', 'alice', true) });
ok('管理员头 Isadmin=true → isAdmin', r.body.user.isAdmin === true, JSON.stringify(r.body));

r = await jfetch(BASE + '/api/me', { headers: H('1002', '%E5%BC%A0%E4%B8%89') });
ok('URL 编码的中文用户名可还原', r.body.user.username === '张三', JSON.stringify(r.body));

const rawZh = Buffer.from('李四', 'utf8').toString('latin1');
r = await jfetch(BASE + '/api/me', { headers: H('1003', rawZh) });
ok('latin1 原始 UTF-8 中文用户名可还原', r.body.user.username === '李四', JSON.stringify(r.body));

r = await jfetch(BASE + '/api/me', { headers: H('../evil', 'x') });
ok('合法校验：非法 uid → 401', r.status === 401, r.status);

r = await jfetch(GW + '/api/me', { headers: H('1000', 'alice') });
ok('带网关前缀 /app/fn-lightup/api/me 可用', r.status === 200 && r.body.user.uid === '1000');

r = await jfetch(GW + '/api/lightup', { headers: H('1000', 'alice') });
ok('新用户记录为空', r.status === 200 && Object.keys(r.body.items).length === 0 && r.body.order.length === 0 && r.body.updatedAt === null, JSON.stringify(r.body));

// 规范化校验
const hebeiAll = CATALOG['130000'];
r = await putRecord('1000', 'alice', {
  items: {
    '999999': null,
    '110000': ['不存在区'],
    '120000': [],
    '130000': [...hebeiAll, hebeiAll[0]],
    '510000': ['成都市', '成都市', '火星市'],
    '540000': 'bad',
    '310000': { x: 1 },
  },
  order: ['999999', '510000', '510000', '130000', 'bogus'],
});
ok('PUT 非法数据被清洗且返回 200', r.status === 200, r.status + ' ' + JSON.stringify(r.body));
ok('  非法 adcode/城市/空数组/非数组被丢弃，全选市→整省 null', JSON.stringify(r.body.items) === JSON.stringify({ '130000': null, '510000': ['成都市'] }), JSON.stringify(r.body.items));
ok('  城市去重，order 仅保留有效项并去重', JSON.stringify(r.body.order) === JSON.stringify(['510000', '130000']), JSON.stringify(r.body.order));
ok('  updatedAt 为 ISO 时间', /^\d{4}-\d{2}-\d{2}T/.test(r.body.updatedAt || ''), r.body.updatedAt);

const file1000 = path.join(DATA_DIR, 'users', '1000.json');
ok('用户 1000 记录落盘 users/1000.json', fs.existsSync(file1000));
const disk1000 = JSON.parse(fs.readFileSync(file1000, 'utf8'));
ok('  落盘内容含 uid/username/items/order', disk1000.uid === '1000' && disk1000.username === 'alice' && disk1000.items['510000'][0] === '成都市' && disk1000.items['130000'] === null, JSON.stringify(disk1000));

r = await jfetch(GW + '/api/lightup', { headers: H('1000', 'alice') });
ok('重新读取与保存一致', r.body.items['510000'][0] === '成都市' && r.body.items['130000'] === null && r.body.order[0] === '510000');

r = await putRecord('1000', 'alice', '{bad json');
ok('非法 JSON → 400', r.status === 400, r.status);

r = await jfetch(GW + '/api/lightup', { method: 'PUT', headers: { 'Content-Type': 'text/plain', ...H('1000', 'alice') }, body: '{}' });
ok('非 application/json → 415', r.status === 415, r.status);

r = await putRecord('1000', 'alice', { items: { '510000': ['x'.repeat(600 * 1024)] } });
ok('超大请求体 → 413', r.status === 413, r.status);

// 用户隔离
r = await jfetch(GW + '/api/lightup', { headers: H('1001', 'bob') });
ok('用户 1001 初始看不到 1000 的数据', Object.keys(r.body.items).length === 0);
r = await putRecord('1001', 'bob', { items: { '110000': null }, order: ['110000'] });
ok('用户 1001 保存自己的记录', r.status === 200 && r.body.items['110000'] === null);
r = await jfetch(GW + '/api/lightup', { headers: H('1000', 'alice') });
ok('用户 1000 的数据未受 1001 影响', r.body.items['130000'] === null && r.body.items['110000'] === undefined && r.body.order.length === 2, JSON.stringify(r.body));
r = await jfetch(GW + '/api/lightup', { headers: H('1001', 'bob') });
ok('用户 1001 只看到自己的记录', JSON.stringify(r.body.items) === JSON.stringify({ '110000': null }) && JSON.stringify(r.body.order) === JSON.stringify(['110000']));
ok('两个用户各自一个文件', fs.existsSync(path.join(DATA_DIR, 'users', '1000.json')) && fs.existsSync(path.join(DATA_DIR, 'users', '1001.json')));

// 静态资源与网关前缀
let res = await fetch(GW);
let html = await res.text();
ok('GET /app/fn-lightup 返回页面并注入 <base href="/app/fn-lightup/">', res.status === 200 && html.includes('<base href="/app/fn-lightup/">') && html.includes('id="app"'));
res = await fetch(GW + '/');
html = await res.text();
ok('GET /app/fn-lightup/ 同样注入 base', res.status === 200 && html.includes('<base href="/app/fn-lightup/">'));
res = await fetch(GW + '/images/icon_64.png');
ok('图标静态资源可访问（image/png）', res.status === 200 && (res.headers.get('content-type') || '').includes('image/png'));
r = await jfetch(GW + '/api/nope', { headers: H('1000', 'alice') });
ok('未知 API → 404 JSON', r.status === 404 && !!r.body.error);
res = await fetch(GW + '/nope.html');
ok('未知路径 → 404', res.status === 404);

/* ======================= 2. 浏览器 ======================= */
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--window-size=1440,1000'] });
const jsErrors = [];
const mkPage = async (w, h, userHeaders, dpr = 1) => {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr });
  await page.setExtraHTTPHeaders(userHeaders);
  page.on('pageerror', e => jsErrors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') jsErrors.push('console: ' + m.text()); });
  await page.goto(GW, { waitUntil: 'load' });
  await sleep(650);
  return page;
};
// 无头模式下 CSS 过渡需要强制出帧
const settle = async (page, ms) => { await sleep(ms); try { await page.screenshot({ clip: { x: 0, y: 0, width: 4, height: 4 } }); } catch (e) { /* 忽略 */ } await sleep(60); };
const txt = (page, sel) => page.$eval(sel, el => el.textContent.trim());
const stat = (page) => page.evaluate(() => ['prov', 'city', 'pct'].map(k => document.querySelector('[data-stat="' + k + '"]').textContent.trim()));
const cls = (page, sel) => page.$eval(sel, el => el.className);
const hasCls = (page, sel, c) => page.$eval(sel, (el, c) => el.classList.contains(c), c);
const clickProv = async (page, ad) => { await page.click(`.map-svg .prov[data-ad="${ad}"]`); await settle(page, 560); };
const clickSel = async (page, sel, wait = 420) => { await page.click(sel); await settle(page, wait); };

const ALICE = H('2000', 'alice');
const BOB = H('2001', 'bob', true);

/* ---------- 2.1 手机端（390×844，用户 alice） ---------- */
const M = await mkPage(390, 844, ALICE, 2);
ok('手机：标题为「点亮中国」且 base 指向网关前缀', (await M.title()) === '点亮中国' && (await M.evaluate(() => document.baseURI)) === GW + '/', await M.evaluate(() => document.baseURI));
ok('手机：页面无「足迹」字样，无分享入口', await M.evaluate(() => !document.body.innerText.includes('足迹') && !document.querySelector('[data-act="share"]')));
ok('手机：底部导航仅「地图 / 我的」两项', await M.$$eval('.nav .tab', els => els.length === 2 && els[0].textContent.trim() === '地图' && els[1].textContent.trim() === '我的'));
ok('手机：底部导航可见、PC 端地图标题隐藏在手机端', await M.$eval('.nav', el => el.offsetParent !== null) && await M.$eval('.mh-title', el => el.offsetParent === null));
ok('手机：34 个省名全部灰蓝显示、初始无点亮', await M.$$eval('.labels text', els => els.length === 34 && els.every(e => e.getAttribute('class') === 'off')));
ok('手机：初始统计 0 / 0 / 0', JSON.stringify(await stat(M)) === JSON.stringify(['0', '0', '0']), JSON.stringify(await stat(M)));
ok('手机：账号区显示 alice · 飞牛账号', (await txt(M, '[data-user="name"]')) === 'alice' && (await txt(M, '[data-user="sub"]')) === '飞牛账号');
ok('手机：空状态引导可见', await M.$$eval('.empty', els => els.length === 1));
ok('手机：无横向溢出', await M.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

// 点四川 → 面板
await clickProv(M, '510000');
ok('手机点四川：底部面板打开，标题/副标题/状态正确', await hasCls(M, '[data-light]', 'open') && (await txt(M, '[data-sh="name"]')) === '四川省' && (await txt(M, '[data-sh="sub"]')) === '下辖 21 个市州' && (await txt(M, '[data-sh="pill"]')) === '未点亮');
ok('手机四川：开关默认关闭、保存禁用、提示引导', await M.$eval('[data-act="toggle"]', el => !el.classList.contains('on')) && await M.$eval('[data-act="save"]', el => el.disabled) && (await txt(M, '[data-sh="hint"]')) === '开启「点亮该省」后可下拉选择城市');
ok('手机：面板打开时遮罩出现', await hasCls(M, '.scrim', 'show'));

await clickSel(M, '[data-act="toggle"]', 350);
ok('手机开启开关：预览整省点亮', (await txt(M, '[data-sh="tgl-sub"]')) === '已开启 · 未选城市将点亮整省' && (await txt(M, '[data-sh="hint"]')) === '未选择城市 · 将点亮整省' && (await txt(M, '[data-sh="pill"]')) === '全部点亮' && await hasCls(M, '.map-svg .prov[data-ad="510000"]', 'full'));

await clickSel(M, '[data-act="dd"]', 500);
ok('手机下拉展开：21 个城市', await hasCls(M, '.dd', 'open') && await M.$$eval('.dd-row', els => els.length) === 21);
await M.type('[data-sh="search"]', '成都'); await settle(M, 300);
ok('手机搜索「成都」：1 行且为成都市', await M.$$eval('.dd-row', els => els.length === 1 && els[0].textContent.trim() === '成都市'));
await clickSel(M, '.dd-row[data-city="成都市"]', 350);
ok('手机勾选成都市：部分点亮预览 + 标签 + 计数', (await txt(M, '[data-sh="pill"]')) === '部分点亮' && await hasCls(M, '.map-svg .prov[data-ad="510000"]', 'partial') && (await txt(M, '.chip-city')) === '成都市×' && (await txt(M, '[data-sh="count"]')) === '已选 1 / 21' && (await txt(M, '[data-sh="hint"]')) === '已选 1 / 21 个市 · 该省将显示为「部分点亮」');

await clickSel(M, '[data-act="save"]', 900);
ok('手机保存四川：toast 提示点亮 1 个市', (await txt(M, '[data-toast]')).includes('四川已点亮 · 点亮 1 个市') && await hasCls(M, '[data-toast]', 'show'), await txt(M, '[data-toast]'));
ok('手机保存后：面板关闭、统计 1 / 1 / 2.9', !(await hasCls(M, '[data-light]', 'open')) && JSON.stringify(await stat(M)) === JSON.stringify(['1', '1', '2.9']), JSON.stringify(await stat(M)));
ok('手机保存后：最近点亮 1 张卡片、省份列表同步', await M.$$eval('.rcard', els => els.length === 1 && els[0].querySelector('.rc-name').textContent === '四川' && els[0].querySelector('.rc-pill').textContent === '部分点亮') && await hasCls(M, '.pchip[data-pick="510000"]', 'partial'));
ok('手机保存后：省名标签为 partial', await M.$$eval('.labels text.partial', els => els.length === 1 && els[0].textContent === '四川'));
ok('未使用 localStorage 存储点亮数据', await M.evaluate(() => Object.keys(localStorage).filter(k => /lightup|china/i.test(k)).length === 0));

// 刷新后仍在（服务端持久化）
await M.reload({ waitUntil: 'load' }); await settle(M, 700);
ok('手机刷新：数据仍在（1 / 1 / 2.9）', JSON.stringify(await stat(M)) === JSON.stringify(['1', '1', '2.9']) && await M.$$eval('.rcard', els => els.length === 1) && await hasCls(M, '.map-svg .prov[data-ad="510000"]', 'partial'));

// 整省点亮（浙江）
await clickProv(M, '330000');
await clickSel(M, '[data-act="toggle"]', 350);
await clickSel(M, '[data-act="save"]', 900);
ok('手机整省点亮浙江：toast、统计 2 / 12 / 5.9、浙江 full', (await txt(M, '[data-toast]')).includes('浙江已点亮 · 整省点亮') && JSON.stringify(await stat(M)) === JSON.stringify(['2', '12', '5.9']) && await hasCls(M, '.map-svg .prov[data-ad="330000"]', 'full') && await M.$$eval('.labels text.full', els => els.length === 1 && els[0].textContent === '浙江'), JSON.stringify(await stat(M)) + ' | ' + await txt(M, '[data-toast]'));
ok('手机最近点亮顺序：浙江排第一', await M.$$eval('.rcard', els => els.length === 2 && els[0].querySelector('.rc-name').textContent === '浙江'));

// 取消（不保存）
await clickProv(M, '320000');
await clickSel(M, '[data-act="toggle"]', 350);
await clickSel(M, '.light-sheet .sh-actions [data-act="close"]', 600);
ok('手机取消：面板关闭且江苏未点亮、数据不变', !(await hasCls(M, '[data-light]', 'open')) && !(await hasCls(M, '.map-svg .prov[data-ad="320000"]', 'full')) && JSON.stringify(await stat(M)) === JSON.stringify(['2', '12', '5.9']));

// 最近点亮卡片 → 取消点亮
await clickSel(M, '.rcard[data-open="330000"]', 560);
ok('手机最近卡片打开浙江：开关开、点击变「取消点亮」', (await txt(M, '[data-sh="name"]')) === '浙江省' && await M.$eval('[data-act="toggle"]', el => el.classList.contains('on')));
await clickSel(M, '[data-act="toggle"]', 350);
ok('手机关闭开关：按钮变为「取消点亮」危险态', (await txt(M, '[data-act="save"]')) === '取消点亮' && await hasCls(M, '[data-act="save"]', 'danger'));
await clickSel(M, '[data-act="save"]', 900);
ok('手机取消点亮浙江：toast、统计回到 1 / 1 / 2.9、标签只剩四川', (await txt(M, '[data-toast]')).includes('浙江 · 已取消点亮') && JSON.stringify(await stat(M)) === JSON.stringify(['1', '1', '2.9']) && await M.$$eval('.labels text:not(.off)', els => els.length === 1 && els[0].textContent === '四川'));

// 「我的」面板
await clickSel(M, '.nav .tab[data-act="me"]', 500);
ok('手机「我的」：打开并显示 alice / UID 2000 / 成员 / 统计', await hasCls(M, '[data-me-sheet]', 'open') && (await txt(M, '[data-me="name"]')) === 'alice' && (await txt(M, '[data-me="uid"]')).includes('UID 2000') && (await txt(M, '[data-me="role"]')) === '成员' && (await txt(M, '[data-me="prov"]')) === '1 / 34' && (await txt(M, '[data-me="city"]')) === '1' && (await txt(M, '[data-me="pct"]')) === '2.9%', JSON.stringify([await txt(M, '[data-me="name"]'), await txt(M, '[data-me="uid"]'), await txt(M, '[data-me="role"]'), await txt(M, '[data-me="prov"]')]));
ok('手机「我的」：导航高亮切到「我的」', await hasCls(M, '.nav .tab[data-act="me"]', 'on') && !(await hasCls(M, '.nav .tab[data-act="tab-map"]', 'on')));
await clickSel(M, '.me-sheet .sh-actions [data-act="close"]', 550);
ok('手机关闭「我的」：面板关闭、导航回到「地图」', !(await hasCls(M, '[data-me-sheet]', 'open')) && await hasCls(M, '.nav .tab[data-act="tab-map"]', 'on'));

// 省份列表 → 北京
await clickSel(M, '.legend .link', 560);
ok('手机省份列表：打开、34 个省份、四川为 partial', await hasCls(M, '[data-list]', 'open') && await M.$$eval('.pchip', els => els.length === 34) && await hasCls(M, '.pchip[data-pick="510000"]', 'partial'));
await clickSel(M, '.pchip[data-pick="110000"]', 560);
ok('手机从列表点北京：列表收起、点亮面板打开为北京市', !(await hasCls(M, '[data-list]', 'open')) && (await txt(M, '[data-sh="name"]')) === '北京市' && (await txt(M, '[data-sh="sub"]')) === '下辖 16 个区');
await clickSel(M, '[data-act="toggle"]', 300);
await clickSel(M, '[data-act="save"]', 900);
ok('手机点亮北京：统计 2 / 17 / 5.9、列表同步 full', JSON.stringify(await stat(M)) === JSON.stringify(['2', '17', '5.9']) && await hasCls(M, '.pchip[data-pick="110000"]', 'full'), JSON.stringify(await stat(M)) + ' | ' + await txt(M, '[data-toast]'));
ok('手机：操作全程无横向溢出', await M.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

/* ---------- 2.2 PC 端（1280×800，同一账号 alice → 共享记录） ---------- */
const D = await mkPage(1280, 800, ALICE);
ok('PC：同一账号跨端同步看到 2 / 17 / 5.9', JSON.stringify(await stat(D)) === JSON.stringify(['2', '17', '5.9']), JSON.stringify(await stat(D)));
ok('PC：底部导航隐藏、地图标题与右侧面板直接展示', await D.$eval('.nav', el => el.offsetParent === null) && await D.$eval('.mh-title', el => el.offsetParent !== null) && await D.$eval('[data-list]', el => el.offsetParent !== null && getComputedStyle(el).position === 'static'));
ok('PC：省份列表 34 个（北京 full / 四川 partial）', await D.$$eval('.pchip', els => els.length === 34) && await hasCls(D, '.pchip[data-pick="110000"]', 'full') && await hasCls(D, '.pchip[data-pick="510000"]', 'partial'));
ok('PC：最近点亮 2 张、省名 34 个（2 个点亮）', await D.$$eval('.rcard', els => els.length === 2) && await D.$$eval('.labels text', els => els.length === 34 && els.filter(e => e.getAttribute('class') !== 'off').length === 2));
ok('PC：无「足迹」字样与分享入口', await D.evaluate(() => !document.body.innerText.includes('足迹') && !document.querySelector('[data-act="share"]')));
ok('PC：无横向/纵向溢出（1280×800 视口铺满）', await D.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.documentElement.scrollHeight <= window.innerHeight));
ok('PC：地图舞台在卡片内且插入图不超出卡片', await D.evaluate(() => { const s = document.querySelector('.map-stage').getBoundingClientRect(); const c = document.querySelector('.mapcard').getBoundingClientRect(); return s.left >= c.left && s.right <= c.right + 1 && s.bottom <= c.bottom + 1; }));

// PC 抽屉：从列表点广东 → 下拉搜索深圳 → 保存
await clickSel(D, '.pchip[data-pick="440000"]', 600);
ok('PC 点列表广东：右侧抽屉打开', await hasCls(D, '[data-light]', 'open') && (await txt(D, '[data-sh="name"]')) === '广东省' && await D.$eval('[data-light]', el => { const r = el.getBoundingClientRect(); return r.left > window.innerWidth / 2 && r.right <= window.innerWidth; }));
await clickSel(D, '[data-act="toggle"]', 350);
await clickSel(D, '[data-act="dd"]', 500);
ok('PC 广东下拉：21 行', await hasCls(D, '.dd', 'open') && await D.$$eval('.dd-row', els => els.length === 21));
await D.type('[data-sh="search"]', '深圳'); await settle(D, 300);
ok('PC 搜索「深圳」：1 行', await D.$$eval('.dd-row', els => els.length === 1 && els[0].textContent.trim() === '深圳市'));
await clickSel(D, '.dd-row[data-city="深圳市"]', 350);
ok('PC 勾选深圳：预览部分点亮、保存按钮可用', (await txt(D, '[data-sh="pill"]')) === '部分点亮' && !(await D.$eval('[data-act="save"]', el => el.disabled)));
await clickSel(D, '[data-act="save"]', 900);
ok('PC 保存广东：统计 3 / 18 / 8.8、抽屉关闭、最近点亮 3 张', JSON.stringify(await stat(D)) === JSON.stringify(['3', '18', '8.8']) && !(await hasCls(D, '[data-light]', 'open')) && await D.$$eval('.rcard', els => els.length === 3) && (await txt(D, '[data-toast]')).includes('广东已点亮 · 点亮 1 个市'), JSON.stringify(await stat(D)) + ' | ' + await txt(D, '[data-toast]'));
ok('PC：localStorage 未用于存数据', await D.evaluate(() => Object.keys(localStorage).filter(k => /lightup|china/i.test(k)).length === 0));

// 我的（PC 账号区）
await clickSel(D, '.account', 500);
ok('PC 账号区打开「我的」：alice / 3 / 34 / 8.8%', await hasCls(D, '[data-me-sheet]', 'open') && (await txt(D, '[data-me="name"]')) === 'alice' && (await txt(D, '[data-me="prov"]')) === '3 / 34' && (await txt(D, '[data-me="pct"]')) === '8.8%', JSON.stringify([await txt(D, '[data-me="name"]'), await txt(D, '[data-me="prov"]'), await txt(D, '[data-me="pct"]')]));
await D.keyboard.press('Escape'); await settle(D, 500);
ok('PC Esc 关闭「我的」', !(await hasCls(D, '[data-me-sheet]', 'open')));

/* ---------- 2.3 第二个账号 bob（管理员）隔离 ---------- */
const B = await mkPage(1280, 800, BOB);
ok('bob 登录：看到自己的空记录（0 / 0 / 0）', JSON.stringify(await stat(B)) === JSON.stringify(['0', '0', '0']) && await B.$$eval('.rcard', els => els.length === 0) && await B.$$eval('.empty', els => els.length === 1), JSON.stringify(await stat(B)));
ok('bob 登录：34 个省名全为 off、列表全未点亮', await B.$$eval('.labels text:not(.off)', els => els.length === 0) && await B.$$eval('.pchip.full,.pchip.partial', els => els.length === 0));
ok('bob 账号区显示「管理员」', (await txt(B, '[data-user="name"]')) === 'bob' && (await txt(B, '[data-user="sub"]')) === '管理员');

await clickSel(B, '.pchip[data-pick="120000"]', 600);
await clickSel(B, '[data-act="toggle"]', 350);
await clickSel(B, '[data-act="save"]', 900);
ok('bob 点亮天津：仅自己统计变为 1 / 16 / 2.9', JSON.stringify(await stat(B)) === JSON.stringify(['1', '16', '2.9']) && await B.$$eval('.rcard', els => els.length === 1 && els[0].querySelector('.rc-name').textContent === '天津'), JSON.stringify(await stat(B)));

let aliceRec = await jfetch(GW + '/api/lightup', { headers: ALICE });
ok('bob 的保存不影响 alice 的服务端记录（3 省 18 市）', Object.keys(aliceRec.body.items).length === 3 && aliceRec.body.items['120000'] === undefined && aliceRec.body.items['440000'][0] === '深圳市' && aliceRec.body.items['510000'][0] === '成都市' && aliceRec.body.items['110000'] === null, JSON.stringify(aliceRec.body));
let bobRec = await jfetch(GW + '/api/lightup', { headers: BOB });
ok('bob 服务端记录独立（仅天津）', JSON.stringify(bobRec.body.items) === JSON.stringify({ '120000': null }) && JSON.stringify(bobRec.body.order) === JSON.stringify(['120000']));
ok('磁盘上两个账号各自一份文件且内容不同', (() => { const a = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'users', '2000.json'), 'utf8')); const b = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'users', '2001.json'), 'utf8')); return a.username === 'alice' && b.username === 'bob' && Object.keys(a.items).length === 3 && Object.keys(b.items).length === 1; })());

// alice 手机端重新加载 → 看到自己的 3 省（含 PC 端点的广东）
await M.reload({ waitUntil: 'load' }); await settle(M, 700);
ok('alice 手机端重新加载：看到 PC 端新点的广东（3 / 18 / 8.8）', JSON.stringify(await stat(M)) === JSON.stringify(['3', '18', '8.8']) && await M.$$eval('.rcard', els => els.length === 3) && await hasCls(M, '.map-svg .prov[data-ad="440000"]', 'partial'), JSON.stringify(await stat(M)));

/* ---------- 2.4 360×640 小屏 ---------- */
const S = await mkPage(360, 640, ALICE, 2);
ok('360×640 小屏：无横向溢出、主要操作可用', await S.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await clickSel(S, '.legend .link', 560);
await clickSel(S, '.pchip[data-pick="820000"]', 560);
ok('360×640：从列表选澳门，面板显示「下辖 8 个堂区」', (await txt(S, '[data-sh="name"]')) === '澳门特别行政区' && (await txt(S, '[data-sh="sub"]')) === '下辖 8 个堂区', (await txt(S, '[data-sh="name"]')) + ' / ' + (await txt(S, '[data-sh="sub"]')));
await clickSel(S, '.light-sheet .sh-actions [data-act="close"]', 500);

ok('全程无 JS 报错', jsErrors.length === 0, jsErrors.join(' | '));

/* ======================= 结束 ======================= */
await browser.close();
server.kill();
await sleep(300);
console.log('\nTOTAL pass=' + pass + ' fail=' + fail);
if (fail > 0) process.exitCode = 1;
