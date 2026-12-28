// 抓取各省下辖的市级行政区列表（数据源：阿里云 DataV GeoAtlas，adcode_full.json）
// 用法：node data/source/fetch_cities.mjs（结果写入同目录 province_cities_raw.json）
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const prov = JSON.parse(fs.readFileSync(path.join(here, 'china_provinces.json'), 'utf8'));
const out = {};
const sleep = ms => new Promise(r=>setTimeout(r,ms));
for (const f of prov.features) {
  const ad = String(f.properties.adcode);
  if (!f.properties.name) continue;
  const url = `https://geo.datav.aliyun.com/areas_v3/bound/${ad}_full.json`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) { out[ad] = { name: f.properties.name, ok:false, status:r.status, cities: [] }; console.log(ad, f.properties.name, 'HTTP', r.status); continue; }
    const g = await r.json();
    const cities = (g.features||[]).map(x=>({ name:x.properties.name, adcode:String(x.properties.adcode), center:x.properties.center||null }));
    out[ad] = { name: f.properties.name, ok:true, cities };
    console.log(ad, f.properties.name, 'cities:', cities.length, cities.map(c=>c.name).join(','));
  } catch(e) { out[ad] = { name: f.properties.name, ok:false, err:String(e), cities: [] }; console.log(ad, f.properties.name, 'ERR', String(e)); }
  await sleep(120);
}
fs.writeFileSync(path.join(here, 'province_cities_raw.json'), JSON.stringify(out));
