#!/usr/bin/env node
'use strict';
/**
 * 点亮中国（fn-lightup）后端服务
 *
 * 运行模式：
 *  - fnOS fpk：cmd/main 注入 FNNAS_GATEWAY_SOCKET，监听 Unix Socket，由飞牛统一网关
 *    以 /app/fn-lightup 前缀转发请求。用户身份只采信网关注入的请求头：
 *      X-Trim-Userid   用户 UID（稳定标识，按它隔离数据）
 *      X-Trim-Username 用户名（仅用于展示）
 *      X-Trim-Isadmin  是否管理员（"true" 才算）
 *    缺少 X-Trim-Userid 的请求一律 401，不猜测身份。
 *  - 本地调试：未设置 FNNAS_GATEWAY_SOCKET 时监听 TCP（PORT，默认 3110），
 *    忽略客户端发来的 X-Trim-* 头，统一按 local 用户处理；
 *    仅当显式设置 DEV_TRUST_HEADERS=1 时才采信 X-Trim-* 头（用于多用户测试，fpk 中不会设置）。
 *
 * 数据：每个用户一份独立记录，保存在 DATA_DIR/users/<uid>.json
 *   { version, uid, username, items: { 省adcode: null | [市名...] }, order: [adcode...], updatedAt }
 *   items[ad] === null 表示整省点亮（未选市或全选市），缺省表示未点亮。
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const APP = 'fn-lightup';
const VERSION = '1.0.0';
const PORT = parseInt(process.env.PORT || '3110', 10);
const GATEWAY_SOCKET = process.env.FNNAS_GATEWAY_SOCKET || '';
const GATEWAY_PREFIX = (process.env.FNNAS_GATEWAY_PREFIX || '/app/' + APP).replace(/\/+$/, '');
const UI_DIR = process.env.UI_DIR || path.join(__dirname, '..', 'ui');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', '.dev-data');
const USERS_DIR = path.join(DATA_DIR, 'users');
const DEV_TRUST_HEADERS = !GATEWAY_SOCKET && process.env.DEV_TRUST_HEADERS === '1';
const MAX_BODY = 512 * 1024;

/* ---------------- 省级/城市目录（构建时由地图数据生成，用于服务端校验） ---------------- */

let CATALOG = {};
try {
  CATALOG = JSON.parse(fs.readFileSync(path.join(__dirname, 'catalog.json'), 'utf8'));
} catch (e) {
  console.error('[' + APP + '] 读取 catalog.json 失败:', e.message);
}
const ADCODES = Object.keys(CATALOG);
const CITY_SETS = {};
ADCODES.forEach(function (ad) { CITY_SETS[ad] = new Set(CATALOG[ad]); });

/* ---------------- 身份 ---------------- */

function decodeHeaderText(v) {
  if (!v) return '';
  let s = String(v);
  // Node 按 latin1 解析请求头，中文用户名需按 utf8 还原；网关若做了 URL 编码也兼容
  if (/[\u0080-\u00ff]/.test(s)) {
    try { s = Buffer.from(s, 'latin1').toString('utf8'); } catch (e) { /* 忽略 */ }
  }
  if (s.indexOf('%') > -1) {
    try { s = decodeURIComponent(s); } catch (e) { /* 忽略 */ }
  }
  return s.trim();
}

function resolveUser(req) {
  if (GATEWAY_SOCKET || DEV_TRUST_HEADERS) {
    const rawId = req.headers['x-trim-userid'];
    const uid = rawId === undefined ? '' : String(rawId).trim();
    if (!uid) return null; // 网关模式（含测试用的受信头模式）下必须有身份头
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(uid)) return null;
    const username = decodeHeaderText(req.headers['x-trim-username']) || ('用户 ' + uid);
    const isAdmin = String(req.headers['x-trim-isadmin'] || '').toLowerCase() === 'true';
    return { uid: uid, username: username, isAdmin: isAdmin, source: 'gateway' };
  }
  return { uid: 'local', username: '本地用户', isAdmin: true, source: 'local' };
}

/* ---------------- 记录读写 ---------------- */

function recordPath(uid) {
  return path.join(USERS_DIR, uid + '.json');
}

/** 校验并规范化记录：只保留合法 adcode 与城市名；空数组=未点亮；全选=整省点亮 */
function normalizeRecord(input) {
  const items = {};
  const src = input && typeof input === 'object' && input.items && typeof input.items === 'object' && !Array.isArray(input.items)
    ? input.items : {};
  ADCODES.forEach(function (ad) {
    if (!Object.prototype.hasOwnProperty.call(src, ad)) return;
    const v = src[ad];
    const all = CATALOG[ad];
    if (v === null) { items[ad] = null; return; }
    if (!Array.isArray(v)) return;
    const seen = new Set();
    v.forEach(function (c) {
      if (typeof c === 'string' && CITY_SETS[ad].has(c)) seen.add(c);
    });
    if (!seen.size) return;
    if (seen.size >= all.length) { items[ad] = null; return; }
    items[ad] = all.filter(function (c) { return seen.has(c); });
  });
  const order = [];
  const rawOrder = input && Array.isArray(input.order) ? input.order : [];
  rawOrder.forEach(function (ad) {
    if (typeof ad === 'string' && Object.prototype.hasOwnProperty.call(items, ad) && order.indexOf(ad) < 0) order.push(ad);
  });
  Object.keys(items).forEach(function (ad) { if (order.indexOf(ad) < 0) order.push(ad); });
  return { items: items, order: order };
}

function loadRecord(uid) {
  const file = recordPath(uid);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const o = JSON.parse(raw);
    const rec = normalizeRecord(o);
    return { items: rec.items, order: rec.order, updatedAt: (o && typeof o.updatedAt === 'string') ? o.updatedAt : null };
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('[' + APP + '] 读取用户记录失败 uid=' + uid + ':', e.message);
    return { items: {}, order: [], updatedAt: null };
  }
}

function saveRecord(uid, username, rec) {
  fs.mkdirSync(USERS_DIR, { recursive: true });
  const now = new Date().toISOString();
  const out = { version: 1, uid: uid, username: username || '', items: rec.items, order: rec.order, updatedAt: now };
  const file = recordPath(uid);
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(out), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
  return out;
}

/* ---------------- HTTP 工具 ---------------- */

function sendJson(res, status, obj) {
  const data = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}

function sendText(res, status, text) {
  const data = Buffer.from(String(text), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    let size = 0;
    let over = false;
    const chunks = [];
    req.on('data', function (c) {
      if (over) return; // 超限后丢弃后续数据，等待响应写出
      size += c.length;
      if (size > limit) {
        over = true;
        const err = new Error('请求体过大');
        err.status = 413;
        reject(err);
        return;
      }
      chunks.push(c);
    });
    req.on('end', function () { if (!over) resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', function (e) { if (!over) reject(e); });
  });
}

/* ---------------- 静态资源 ---------------- */

function serveIndex(res, basePath) {
  fs.readFile(path.join(UI_DIR, 'index.html'), 'utf8', function (err, html) {
    if (err) {
      console.error('[' + APP + '] 读取 index.html 失败:', err.message);
      return sendText(res, 500, 'index.html missing');
    }
    const baseHref = basePath ? basePath + '/' : '/';
    const out = html.replace('<head>', '<head>\n  <base href="' + baseHref + '">');
    const data = Buffer.from(out, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': data.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  });
}

function serveStatic(res, urlPath) {
  const rel = urlPath.replace(/^\/+/, '');
  if (!/^images\/[A-Za-z0-9_.-]+$/.test(rel)) return sendText(res, 404, 'Not Found');
  const file = path.join(UI_DIR, rel);
  fs.readFile(file, function (err, buf) {
    if (err) return sendText(res, 404, 'Not Found');
    const ext = path.extname(file).toLowerCase();
    const type = ext === '.png' ? 'image/png' : (ext === '.svg' ? 'image/svg+xml' : 'application/octet-stream');
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(buf);
  });
}

/* ---------------- API ---------------- */

async function handleApi(req, res, urlPath) {
  const user = resolveUser(req);
  if (!user) {
    return sendJson(res, 401, { error: '未识别到飞牛账号，请从飞牛桌面打开本应用' });
  }
  try {
    if (urlPath === '/api/me' && req.method === 'GET') {
      return sendJson(res, 200, {
        user: { uid: user.uid, username: user.username, isAdmin: user.isAdmin, source: user.source },
        version: VERSION,
      });
    }
    if (urlPath === '/api/lightup' && req.method === 'GET') {
      const rec = loadRecord(user.uid);
      return sendJson(res, 200, { items: rec.items, order: rec.order, updatedAt: rec.updatedAt });
    }
    if (urlPath === '/api/lightup' && (req.method === 'PUT' || req.method === 'POST')) {
      // 仅接受 application/json：跨站表单无法直接提交，跨站 fetch 需预检
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      if (!ct.startsWith('application/json')) {
        return sendJson(res, 415, { error: 'Content-Type 必须为 application/json' });
      }
      let body;
      try {
        const raw = await readBody(req, MAX_BODY);
        body = JSON.parse(raw || '{}');
      } catch (e) {
        if (e.status === 413) return sendJson(res, 413, { error: '请求体过大' });
        return sendJson(res, 400, { error: '请求体不是合法 JSON' });
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return sendJson(res, 400, { error: '请求体格式错误' });
      }
      const rec = normalizeRecord(body);
      const saved = saveRecord(user.uid, user.username, rec);
      return sendJson(res, 200, { items: saved.items, order: saved.order, updatedAt: saved.updatedAt });
    }
    return sendJson(res, 404, { error: '接口不存在' });
  } catch (e) {
    const status = e.status || 500;
    console.error('[' + APP + '] api error ' + req.method + ' ' + urlPath + ' uid=' + user.uid + ': ' + e.message);
    if (!res.headersSent) {
      sendJson(res, status, { error: status === 413 ? '请求体过大' : '服务器内部错误' });
    }
    return undefined;
  }
}

/* ---------------- 请求入口 ---------------- */

const server = http.createServer(function (req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch (e) {
    return sendText(res, 400, 'Bad Request');
  }
  // 去掉网关前缀（统一网关转发时路径带 /app/fn-lightup）
  let basePath = '';
  if (urlPath === GATEWAY_PREFIX) {
    basePath = GATEWAY_PREFIX;
    urlPath = '/';
  } else if (urlPath.startsWith(GATEWAY_PREFIX + '/')) {
    basePath = GATEWAY_PREFIX;
    urlPath = urlPath.slice(GATEWAY_PREFIX.length);
  }
  if (!urlPath.startsWith('/')) urlPath = '/' + urlPath;

  if (req.method === 'GET' && (urlPath === '/' || urlPath === '/index.html')) {
    return serveIndex(res, basePath);
  }
  if (req.method === 'GET' && urlPath === '/health') {
    return sendText(res, 200, 'OK');
  }
  if (req.method === 'GET' && urlPath === '/favicon.ico') {
    return serveStatic(res, '/images/icon_64.png');
  }
  if (urlPath.startsWith('/api/')) {
    return handleApi(req, res, urlPath);
  }
  if (req.method === 'GET') {
    return serveStatic(res, urlPath);
  }
  return sendText(res, 405, 'Method Not Allowed');
});

/* ---------------- 启动 / 停止 ---------------- */

function shutdown() {
  try {
    if (GATEWAY_SOCKET) {
      server.close(function () {
        try { fs.unlinkSync(GATEWAY_SOCKET); } catch (e) { /* 忽略 */ }
        process.exit(0);
      });
      setTimeout(function () { process.exit(0); }, 2000);
    } else {
      server.close(function () { process.exit(0); });
      setTimeout(function () { process.exit(0); }, 2000);
    }
  } catch (e) {
    process.exit(0);
  }
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

if (GATEWAY_SOCKET) {
  // 统一网关模式：监听 Unix Socket，身份头只在此模式下可信
  fs.mkdirSync(path.dirname(GATEWAY_SOCKET), { recursive: true });
  try { fs.unlinkSync(GATEWAY_SOCKET); } catch (e) { /* 不存在则忽略 */ }
  server.listen(GATEWAY_SOCKET, function () {
    try { fs.chmodSync(GATEWAY_SOCKET, 0o660); } catch (e) { /* 忽略权限设置失败 */ }
    console.log('[' + APP + '] v' + VERSION + ' listening on unix socket ' + GATEWAY_SOCKET + ', prefix=' + GATEWAY_PREFIX + ', data=' + DATA_DIR);
  });
  server.on('error', function (e) {
    console.error('[' + APP + '] socket listen error:', e);
    process.exit(1);
  });
} else {
  // 本地调试模式：TCP
  server.listen(PORT, function () {
    console.log('[' + APP + '] v' + VERSION + ' dev mode: http://localhost:' + PORT + ' (prefix=' + GATEWAY_PREFIX + ', data=' + DATA_DIR + (DEV_TRUST_HEADERS ? ', trust headers=1' : '') + ')');
  });
  server.on('error', function (e) {
    console.error('[' + APP + '] listen error:', e);
    process.exit(1);
  });
}
