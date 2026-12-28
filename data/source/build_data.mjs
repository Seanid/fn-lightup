// 把 DataV GeoAtlas 原始边界投影为前端可直接渲染的 SVG 路径数据
// 用法：node data/source/build_data.mjs（输出 data/map_data.json）
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const geo = JSON.parse(fs.readFileSync(path.join(here, 'china_provinces.json'), 'utf8'));
const raw = JSON.parse(fs.readFileSync(path.join(here, 'province_cities_raw.json'), 'utf8'));
const SHORT = {'110000':'北京','120000':'天津','130000':'河北','140000':'山西','150000':'内蒙古','210000':'辽宁','220000':'吉林','230000':'黑龙江','310000':'上海','320000':'江苏','330000':'浙江','340000':'安徽','350000':'福建','360000':'江西','370000':'山东','410000':'河南','420000':'湖北','430000':'湖南','440000':'广东','450000':'广西','460000':'海南','500000':'重庆','510000':'四川','520000':'贵州','530000':'云南','540000':'西藏','610000':'陕西','620000':'甘肃','630000':'青海','640000':'宁夏','650000':'新疆','710000':'台湾','810000':'香港','820000':'澳门'};
const TAIWAN = ['台北市','新北市','桃园市','台中市','台南市','高雄市','基隆市','新竹市','嘉义市','新竹县','苗栗县','彰化县','南投县','云林县','嘉义县','屏东县','宜兰县','花莲县','台东县','澎湖县','金门县','连江县'];
const mercY = (lat) => { const r = lat*Math.PI/180; return Math.log(Math.tan(Math.PI/4 + r/2)) * 180/Math.PI; };
function makeProj(lonMin, lonMax, latMin, latMax, width) {
  const k = width/(lonMax-lonMin); const y0 = mercY(latMax); const h = (y0 - mercY(latMin))*k;
  return { k, lonMin, y0, h, xy: ([lon,lat]) => [ (lon-lonMin)*k, (y0-mercY(lat))*k ] };
}
const MAIN = makeProj(73.4, 137.8, 17.7, 53.8, 1000);
const INSET = makeProj(105.0, 124.5, 2.5, 26.5, 400);
function ringArea(pts){ let a=0; for(let i=0,j=pts.length-1;i<pts.length;j=i++) a += (pts[j][0]+pts[i][0])*(pts[j][1]-pts[i][1]); return Math.abs(a/2); }
function buildPath(geom, P, minArea) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  let d = ''; let kept=0, dropped=0;
  const rings = []; let maxA = -1, maxI = -1;
  polys.forEach(poly => poly.forEach(ring => {
    const pr = []; let px=null, py=null;
    for (const c of ring) { const [x,y]=P.xy(c); const rx=Math.round(x), ry=Math.round(y); if (rx===px && ry===py) continue; pr.push([rx,ry]); px=rx; py=ry; }
    if (pr.length < 3) return;
    const a = ringArea(pr); rings.push({pr,a});
    if (a > maxA) { maxA = a; maxI = rings.length-1; }
  }));
  rings.forEach((r, idx) => {
    if (r.a < minArea && idx !== maxI) { dropped++; return; }
    kept++;
    let s = '';
    r.pr.forEach(([x,y],i)=>{ s += (i===0?'M':'L') + x + ' ' + y; });
    d += s + 'Z';
  });
  return { d, kept, dropped };
}
const provinces = [];
let dk=0, dd=0;
for (const f of geo.features) {
  const ad = String(f.properties.adcode); if (ad === '100000_JD') continue;
  const cities = (ad === '710000') ? TAIWAN : (raw[ad]?.cities || []).map(c=>c.name);
  const m = buildPath(f.geometry, MAIN, 6), i = buildPath(f.geometry, INSET, 2.5);
  dk+=m.kept+i.kept; dd+=m.dropped+i.dropped;
  const mc = MAIN.xy(f.properties.center), ic = INSET.xy(f.properties.center);
  provinces.push({ ad, name: f.properties.name, short: SHORT[ad], center: f.properties.center, mx: Math.round(mc[0]), my: Math.round(mc[1]), ix: Math.round(ic[0]), iy: Math.round(ic[1]), d: m.d, di: i.d, cities });
}
const jd = geo.features.find(f=>String(f.properties.adcode)==='100000_JD');
const jm = buildPath(jd.geometry, MAIN, 0), ji = buildPath(jd.geometry, INSET, 0);
console.log('rings kept', dk, 'dropped', dd, 'jd rings', jm.kept, 'jd len', jm.d.length);
const out = { W: 1000, H: Math.round(MAIN.h), insetW: 400, insetH: Math.round(INSET.h), provinces, jdMain: jm.d, jdInset: ji.d };
const outPath = path.join(here, '..', 'map_data.json');
fs.writeFileSync(outPath, JSON.stringify(out));
console.log('json bytes', fs.statSync(outPath).size, 'H', out.H, 'insetH', out.insetH, 'cityTotal', provinces.reduce((a,p)=>a+p.cities.length,0));
