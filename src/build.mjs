// 构建生产版前端：把地图数据注入 ui.html → app/ui/index.html，同时生成服务端校验用的 catalog.json
// 用法：node src/build.mjs（在 fpk 目录或任意目录执行均可）
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fpkRoot = path.resolve(here, '..');

const dataPath = path.join(fpkRoot, 'data', 'map_data.json');
const tplPath = path.join(here, 'ui.html');
const outHtml = path.join(fpkRoot, 'app', 'ui', 'index.html');
const outCatalog = path.join(fpkRoot, 'app', 'server', 'catalog.json');

const D = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
let tpl = fs.readFileSync(tplPath, 'utf8');

const rep = (token, value) => {
  if (!tpl.includes(token)) throw new Error('模板缺少占位符: ' + token);
  tpl = tpl.split(token).join(value);
};
rep('__MAP_DATA_JSON__', JSON.stringify(D));
rep('__W__', String(D.W));
rep('__H__', String(D.H));
rep('__IW__', String(D.insetW));
rep('__IH__', String(D.insetH));
rep('__JD_MAIN__', D.jdMain);
rep('__JD_INSET__', D.jdInset);

const left = tpl.match(/__(?:W|H|IW|IH|JD_MAIN|JD_INSET|MAP_DATA_JSON)__/g);
if (left) {
  throw new Error('仍有未替换的占位符: ' + left.join(','));
}

fs.mkdirSync(path.dirname(outHtml), { recursive: true });
fs.writeFileSync(outHtml, tpl, 'utf8');

const catalog = {};
for (const p of D.provinces) catalog[p.ad] = p.cities;
fs.writeFileSync(outCatalog, JSON.stringify(catalog), 'utf8');

console.log('[build] ' + outHtml + '  ' + (fs.statSync(outHtml).size / 1024).toFixed(1) + ' KB');
console.log('[build] ' + outCatalog + '  ' + Object.keys(catalog).length + ' 个省 / ' + Object.values(catalog).reduce((a, c) => a + c.length, 0) + ' 个市');
