// 生成 fpk 图标：深夜蓝底 + 鎏金中国版图（使用与前端一致的地图轮廓数据）
// 依赖 sharp：在仓库根目录执行 npm i sharp（或全局可用），用法：node src/gen-icons.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
let sharp;
try {
  sharp = require('sharp');
} catch (e) {
  console.error('未找到 sharp，请先安装：npm i sharp（或设置 NODE_PATH 指向已安装 sharp 的 node_modules）');
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const fpkRoot = path.resolve(here, '..');
const D = JSON.parse(fs.readFileSync(path.join(fpkRoot, 'data', 'map_data.json'), 'utf8'));

const paths = D.provinces.map(p => `<path d="${p.d}"/>`).join('');

const svg = `
<svg width="256" height="256" viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1B2C52"/>
      <stop offset="1" stop-color="#0A1122"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFE28F"/>
      <stop offset="1" stop-color="#FF8E38"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.52" r="0.55">
      <stop offset="0" stop-color="#FFA646" stop-opacity="0.42"/>
      <stop offset="1" stop-color="#FFA646" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="3" y="3" width="250" height="250" rx="58" fill="url(#bg)"/>
  <rect x="3" y="3" width="250" height="250" rx="58" fill="url(#glow)"/>
  <rect x="3" y="3" width="250" height="250" rx="58" fill="none" stroke="#33497A" stroke-width="4"/>
  <g transform="translate(28,50) scale(0.2)" fill="url(#gold)" stroke="#0B1326" stroke-width="2.6" stroke-linejoin="round">
    ${paths}
  </g>
  <path d="M206 40l3.2 8.8 8.8 3.2-8.8 3.2-3.2 8.8-3.2-8.8-8.8-3.2 8.8-3.2z" fill="#FFE7A8"/>
</svg>`;

const targets = [
  [256, path.join(fpkRoot, 'ICON_256.PNG')],
  [64, path.join(fpkRoot, 'ICON.PNG')],
  [256, path.join(fpkRoot, 'app', 'ui', 'images', 'icon_256.png')],
  [64, path.join(fpkRoot, 'app', 'ui', 'images', 'icon_64.png')],
];

for (const [size, out] of targets) {
  const buf = await sharp(Buffer.from(svg)).resize(size, size).png().toBuffer();
  fs.writeFileSync(out, buf);
  console.log('[icon]', out, size, buf.length + 'B');
}
