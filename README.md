# fn-lightup · 点亮中国

一款运行在飞牛 fnOS 上的中国地图点亮应用：整张地图默认全暗、省名常显，点击省份后打开点亮面板，既可整省点亮，也可下拉多选去过的市；实时统计并保存。

应用接入**飞牛统一网关**（Unix Socket，不占独立端口）与**飞牛用户体系**，每个飞牛账号在 NAS 本地独立保存一份点亮记录。

- 版本：v1.0.0 ｜ 平台：x86（fnOS ≥ 0.8.0） ｜ 应用名：`fn-lightup`
- 形态：fpk 应用，桌面图标为 iframe 入口（在飞牛桌面内直接打开）
- 技术栈：原生 HTML / CSS / JS 单页 + Node.js 22 后端（无第三方依赖）+ 自绘 SVG 地图（离线可用）

## 预览

手机端（390 × 844）：

| 首页 | 点亮面板 · 城市下拉 | 我的 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/preview-mobile-home.png" width="250" alt="手机首页"> | <img src="docs/screenshots/preview-mobile-sheet.png" width="250" alt="点亮面板与城市下拉"> | <img src="docs/screenshots/preview-mobile-me.png" width="250" alt="我的"> |

PC 端（1280 × 800）：

| 首页 | 点亮抽屉 |
| :---: | :---: |
| <img src="docs/screenshots/preview-pc-home.png" width="640" alt="PC 首页"> | <img src="docs/screenshots/preview-pc-drawer.png" width="640" alt="PC 点亮抽屉"> |

> 预览图中的点亮数据为演示数据；首次安装后所有省份默认未点亮。

## 功能特性

- **点亮中国地图**：34 个省级行政区 + 南海诸岛插图，自绘 SVG，不依赖任何在线地图服务
- **省份三态**：未点亮（深蓝灰）/ 部分点亮（琥珀，选了部分市）/ 全部点亮（鎏金，整省或选满全部市），未点亮时也常显省名
- **点亮的市**：「点亮该省」总开关 + 城市下拉多选，支持搜索、全选、清空、标签移除
- **统计与最近点亮**：已点亮省份 / 城市 / 点亮率实时汇总；「最近点亮」按保存时间排序，可再次打开修改或取消点亮
- **手机 + PC 自适应**：一套页面，`< 1024px` 单列 + 底部导航 + 底部抽屉；`≥ 1024px` 顶栏 + 大地图 + 右侧常驻面板 + 右侧抽屉
- **按账号隔离**：只采信飞牛网关注入的 `X-Trim-Userid`，记录保存为 `$TRIM_PKGVAR/users/<uid>.json`
- **「我的」**：显示当前飞牛账号（用户名、UID、角色）与个人统计，说明数据归属
- **精简入口**：当前版本只保留核心点亮功能，足迹页与分享海报已隐藏

## 安装到 fnOS

1. 获取 `fn-lightup.fpk`：
   - 从本仓库的 **Releases** 下载已构建安装包；或
   - 按下方「构建与打包」自行生成（`fnpack build`）
2. 打开飞牛网页端：**应用中心 → 设置（右上角齿轮）→ 手动安装**
3. 选择 `fn-lightup.fpk`，确认安装
4. 安装完成后桌面出现「点亮中国」图标，点击即在当前页面打开

> 要求 fnOS ≥ 0.8.0，x86 平台。应用内置 Node.js v22 运行时，无需系统额外安装。
> 安装包不在 Git 仓库中（含 100MB+ 运行时二进制），需通过 Releases 或自行打包获取。

## 使用说明

1. 从飞牛桌面图标进入应用，页面自动识别当前飞牛账号
2. 点击地图上的省份（或右侧「省份列表」里的省份）打开点亮面板
3. 打开「点亮该省」开关，在下拉框中勾选去过的市（可搜索、全选、清空，或点标签 × 移除），点击「点亮并保存」
4. 未选择任何市时保存，表示**整省点亮**；选满全部市也等价于整省点亮；选了部分市为**部分点亮**
5. 已点亮省份再次打开面板，关闭开关后保存即可**取消点亮**

双端布局：

| 屏幕宽度 | 布局 | 点亮面板 |
| --- | --- | --- |
| `< 1024px`（手机 / 竖屏平板） | 单列：标题 + 数据卡 → 地图 → 最近点亮；底部导航「地图 / 我的」 | 底部抽屉，城市下拉在面板内展开 |
| `≥ 1024px`（PC / 横屏平板） | 顶部栏（品牌 + 统计 + 操作）+ 大地图 + 右侧常驻面板（最近点亮 / 省份列表） | 右侧浮层抽屉 |

## 架构

```
飞牛桌面（iframe 入口，/app/fn-lightup）
        │
        ▼
飞牛统一网关 ── Unix Socket：${TRIM_APPDEST}/fn-lightup.sock
        │        注入 X-Trim-Userid / X-Trim-Username / X-Trim-Isadmin
        ▼
app/server/server.js（Node.js 22，仅内置模块）
        ├─ GET  /api/me       当前用户信息
        ├─ GET  /api/lightup  读取 users/<uid>.json
        ├─ PUT  /api/lightup  校验并规范化 → 原子写入
        └─ GET  /             返回 app/ui/index.html（注入 <base href>）
```

- 应用不监听 TCP 端口（`manifest` 中 `service_port=0`、`ctl_stop=true`），仅由网关经 Unix Socket 转发请求
- 网关模式下，身份只取网关注入的 `X-Trim-*` 请求头；缺少 `X-Trim-Userid` 一律返回 `401`，不猜测、不回退到公共账号
- 前端为单个静态页 `app/ui/index.html`（地图数据与样式、脚本全部内联，约 380KB），运行时零外部请求

## 目录结构

```
fn-lightup/
├── manifest                  # fpk 应用清单（appname=fn-lightup，版本、平台、changelog）
├── ICON.PNG / ICON_256.PNG   # 应用图标
├── README.md / CHANGELOG.md
├── cmd/                      # fpk 生命周期脚本；main 注入网关环境变量并启动服务
├── config/                   # privilege（package 用户运行）、resource
├── wizard/                   # 配置向导（当前为空）
├── app/
│   ├── ui/
│   │   ├── config            # 桌面入口声明（iframe + gatewaySocket / gatewayPrefix）
│   │   ├── index.html        # 前端构建产物（由 src/build.mjs 生成）
│   │   └── images/           # 图标资源
│   └── server/
│       ├── server.js         # Node 后端（网关 / TCP 调试双模式，无第三方依赖）
│       ├── catalog.json      # 省级 / 城市目录（构建产物，服务端校验用）
│       └── node              # Linux x64 Node.js v22 运行时（不入库，见「构建与打包」）
├── src/
│   ├── ui.html               # 生产版单页前端模板（含 __MAP_DATA_JSON__ 等占位符）
│   ├── build.mjs             # 构建：src/ui.html + data/map_data.json → app/ui/index.html + catalog.json
│   └── gen-icons.mjs         # 生成图标（依赖 sharp，可选）
├── data/
│   ├── map_data.json         # 地图构建输入：34 省投影后的 SVG 路径、中心点、下辖城市列表
│   └── source/               # 原始数据与处理脚本
│       ├── china_provinces.json      # DataV GeoAtlas 省级边界（含南海诸岛 / 断续线）
│       ├── province_cities_raw.json  # 各省下辖市列表抓取结果
│       ├── fetch_cities.mjs          # 抓取各省下辖城市列表
│       └── build_data.mjs            # 墨卡托投影 + 抽稀 → data/map_data.json
├── docs/screenshots/         # README 使用的预览图
└── qa/
    ├── test.mjs              # 端到端测试（API + 浏览器 + 多用户隔离 + 双端布局）
    ├── shots.mjs             # 截图与多尺寸适配检查
    └── package.json
```

## 身份与数据隔离

统一网关在转发前校验飞牛登录态并注入以下请求头，后端只在 Unix Socket 模式下采信：

| Header | 含义 | 用途 |
| --- | --- | --- |
| `X-Trim-Userid` | 用户 UID（如 `1000`） | **稳定用户标识**，按它分文件存数据 |
| `X-Trim-Username` | 用户名 | 仅用于「我的」展示与记录中的 `username` 字段（兼容 UTF-8 原始字节与 URL 编码） |
| `X-Trim-Isadmin` | 是否管理员（`"true"`） | 「我的」展示角色 |

- 网关模式下缺少或非法的 `X-Trim-Userid` 一律返回 `401`
- UID 仅允许 `[A-Za-z0-9_-]{1,64}`，杜绝路径穿越
- 本地 TCP 调试模式（未设置 `FNNAS_GATEWAY_SOCKET`）忽略客户端发来的所有 `X-Trim-*` 头，统一按 `local` 用户处理
- 仅本地测试时显式设置 `DEV_TRUST_HEADERS=1` 才会在 TCP 模式采信 `X-Trim-*` 头（`cmd/main` 不会设置）

数据文件：`$TRIM_PKGVAR/users/<uid>.json`（升级保留）

```json
{
  "version": 1,
  "uid": "1000",
  "username": "alice",
  "items": { "510000": ["成都市", "乐山市"], "330000": null },
  "order": ["330000", "510000"],
  "updatedAt": "2026-12-28T03:31:47.022Z"
}
```

- `items[省 adcode] = null` 表示整省点亮；数组表示选中的市；缺省表示未点亮
- 写入采用「临时文件 + rename」原子替换，文件权限 `0600`
- 保存前服务端规范化校验：丢弃非法 adcode 与不在目录内的城市，城市去重并按目录顺序排列；空数组视为未点亮；选满全部市等价于 `null`（整省点亮）；`order` 仅保留有效且已点亮的省份

## 后端 API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/me` | 当前用户 `{ user: { uid, username, isAdmin, source }, version }` |
| GET | `/api/lightup` | 当前用户的点亮记录 `{ items, order, updatedAt }` |
| PUT / POST | `/api/lightup` | 保存整份记录，请求体 `{ items, order }`，`Content-Type: application/json`，上限 512KB |
| GET | `/health` | 存活检查，返回 `OK` |
| GET | `/`、`/index.html`、`/images/*`、`/favicon.ico` | 前端页面与静态资源 |

错误响应统一为 `{ "error": "..." }`：`401` 未识别到飞牛账号、`400` JSON 非法或格式错误、`404` 接口不存在、`405` 方法不支持、`413` 请求体过大、`415` 非 JSON 请求。

无论是否带 `/app/fn-lightup` 前缀，服务都会先剥离网关前缀再路由；页面会注入对应的 `<base href>`，因此前端在网关与直连两种模式下都能正确请求资源。

## 本地开发与调试

环境要求：Node.js ≥ 18（`src/build.mjs` 与 `qa/` 脚本使用 ESM）。应用包内自带的是 Node.js 22。

```bash
# 在仓库根目录执行：TCP 调试模式，默认 http://localhost:3110
node app/server/server.js
# 数据写入 .dev-data/users/local.json，以「本地用户」身份访问

# 需要模拟多个飞牛用户（验证隔离）时：
DEV_TRUST_HEADERS=1 PORT=3211 DATA_DIR=./.test-data node app/server/server.js
curl -H 'X-Trim-Userid: 1000' -H 'X-Trim-Username: alice' http://localhost:3211/api/me
```

服务端环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3110` | TCP 模式监听端口（设置网关 Socket 后不监听 TCP） |
| `FNNAS_GATEWAY_SOCKET` | — | Unix Socket 路径；设置后进入网关模式，只采信网关头 |
| `FNNAS_GATEWAY_PREFIX` | `/app/fn-lightup` | 网关路径前缀，路由前自动剥离并注入 `<base>` |
| `UI_DIR` | `app/ui` | 前端静态文件目录 |
| `DATA_DIR` | `.dev-data` | 数据目录，用户记录位于 `DATA_DIR/users/<uid>.json` |
| `DEV_TRUST_HEADERS` | — | 仅本地测试：TCP 模式下也采信 `X-Trim-*` 头 |

## 测试

```bash
cd qa
npm i puppeteer-core      # 仅测试依赖；需要本机 Chrome 或 Edge（自动探测，可用 CHROME_PATH 指定）
node test.mjs             # 90 项端到端断言
```

`test.mjs` 会在 3211 端口自行拉起后端（数据写入 `.test-data/`），覆盖：

- 后端 API：身份头识别（含中文用户名）、401、数据清洗与规范化、多用户隔离、网关前缀与 `<base>`、413 / 415 / 400 / 404
- 浏览器交互：手机 390×844（点亮、下拉多选、搜索、全选、保存、取消）、PC 1280×800（抽屉、省份列表）、第二账号管理员、360×640 小屏
- 页面不出现「足迹」入口，全程无 JS 报错

多尺寸适配检查需先启动 3110 预览服务：

```bash
node qa/shots.mjs         # 截图输出到 qa/.out/，并检查 360×640 ~ 1920×1080 无横向溢出、地图不超出卡片
```

## 构建与打包

```bash
# 1. 修改前端后重新生成 app/ui/index.html 与 app/server/catalog.json
node src/build.mjs

# 2. 可选：重新生成图标（需要 sharp：npm i sharp）
node src/gen-icons.mjs

# 3. 放入 Node 运行时（Linux x64 v22；不入库，首次 clone 后需执行一次）
curl -fsSLO https://nodejs.org/dist/v22.14.0/node-v22.14.0-linux-x64.tar.xz
tar -xJf node-v22.14.0-linux-x64.tar.xz
cp node-v22.14.0-linux-x64/bin/node app/server/node
chmod +x app/server/node

# 4. 在仓库根目录使用飞牛官方 fnpack 工具打包，产物 fn-lightup.fpk
fnpack build
```

发版约定：修改代码后同步递增 `manifest` 中的 `version` 与 `changelog`、`app/server/server.js` 的 `VERSION`，并在 `CHANGELOG.md` 记录。

`fnpack build` 只打包 `manifest`、`cmd/`、`config/`、`wizard/`、`ICON*.PNG`、`app/ui/`、`app/server/`；`src/`、`data/`、`docs/`、`qa/` 不进安装包。

地图数据一般无需重新生成；如需更新，`data/source/` 中 `fetch_cities.mjs`（联网抓取 DataV 城市列表）与 `build_data.mjs`（投影、抽稀并输出 `data/map_data.json`）可重复执行。

## 地图数据与合规说明

- 地图为**自绘 SVG 示意图**，不加载任何在线瓦片或第三方地图 JS SDK，运行时无外部网络请求
- 省级边界数据来自阿里云 DataV.GeoAtlas 公开行政区划边界（`geo.datav.aliyun.com/areas_v3/bound/`，基于高德开放平台），原始文件与处理脚本见 `data/source/`
- 完整呈现 34 个省级行政区（含台湾省、香港特别行政区、澳门特别行政区）及南海诸岛插图与断续线
- 本应用仅用于个人足迹记录与展示，地图边界为示意用途，不作为标准地图或测绘依据；如用于公开出版、商业发布等场景，请替换为自然资源部标准地图服务 / 天地图等合规底图并遵守地图审核相关规定
- 隐私：点亮记录仅保存在 NAS 本机 `$TRIM_PKGVAR/users/<uid>.json`，不上传第三方；不采集位置，无埋点

## 故障排查

| 现象 | 排查方向 |
| --- | --- |
| 提示「未识别到飞牛账号」（401） | 需从飞牛桌面图标进入（经统一网关）。直接访问 `http://NAS_IP:3110` 仅适用于本地 TCP 调试模式。仍失败时查看 `${TRIM_PKGVAR}/app.log`，确认网关是否转发了 `X-Trim-Userid` 请求头 |
| 应用无法启动 | 查看 `${TRIM_PKGVAR}/app.log`；确认 `app/server/node` 存在且有可执行权限（`cmd/main` 启动时会 `chmod +x` 兜底） |
| 数据备份 / 迁移 | 备份 `${TRIM_PKGVAR}/users/` 目录即可；升级应用不会清除应用数据目录 |
| ARM 机型 | 当前 `manifest` 为 `platform=x86` 且内置 linux-x64 Node；ARM 机型需替换为 linux-arm64 版 Node 并调整平台后重新打包 |
| 本地测试报找不到 Chrome | 设置环境变量 `CHROME_PATH` 指向 Chrome / Edge 可执行文件 |

## 变更记录

见 [CHANGELOG.md](CHANGELOG.md)。
