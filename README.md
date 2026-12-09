# 脚本拦截看板

登记跨域脚本拦截规则，核对启用前后的请求过滤及安全风险处置。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── index.html            Vue 工作台入口（17 个通用模块 + Vue 版存储/违规页）
│   ├── storage.html          轻量存储审计台独立入口（原生 DOM，gzip 后首开 JS ≈ 15 KB）
│   ├── desk.html             现场简报编辑台独立入口
│   ├── src/views/WorkbenchView.vue|tsx  全部通用模块共享工作台
│   ├── src/storage-audit/    存储采样领域层：真实读取、体积/时间/原文留档、跨标签库
│   ├── src/storage-standalone/  storage.html 的原生视图（检索定位/登记/复查/回查）
│   ├── src/violation/        违规事件案件流：采样绑定、100 字节复查门禁、确认锁定
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev/preview 配置；preview 把 /storage 指向 storage.html
├── verify/                   端到端自检脚本与截图（Playwright + 本机 Chromium）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 拦截规则 | `filtr` | 拦截规则 | 规则名称、匹配模式、生效范围 |
| 跨域白名单 | `domain` | 跨域白名单 | 域名、通配范围、协议限制 |
| 脚本标签 | `script` | 脚本标签 | 标签来源、脚本摘要、哈希校验 |
| CSP策略 | `csp` | CSP策略 | 策略名称、允许来源、报告端点 |
| 违规事件 | `violation` | 违规事件 | 受侵资源、违规类型、发生时刻 |
| 注入检测 | `inject` | 注入检测 | 检测规则、目标元素、检测时刻 |
| 沙箱隔离 | `sandbox` | 沙箱隔离 | 隔离标识、宿主页面、隔离等级 |
| 内嵌框架 | `iframe` | 内嵌框架 | 框架来源、权限声明、嵌套深度 |
| Cookie策略 | `cookie` | Cookie策略 | 站点范围、跨站行为、安全标记 |
| 重定向链 | `redirect` | 重定向链 | 起始URL、跳转次数、最终目标 |
| 表单提交 | `form` | 表单提交 | 表单编号、提交目标、字段加密 |
| 存储审计 | `storage` | 存储审计 | 存储类型、键名列表、数据体积 |
| Worker审查 | `worker` | Worker审查 | Worker脚本、消息端口、终止条件 |
| eval追踪 | `eval` | eval追踪 | 调用来源、参数预览、异常处理 |
| 导航策略 | `nav` | 导航策略 | 目标URL、打开方式、来源验证 |
| 协议检查 | `protoc` | 协议检查 | 请求URL、协议版本、证书链 |
| 资源哈希 | `hash` | 资源哈希 | 资源路径、算法名称、哈希数值 |
| 污点汇集 | `sink` | 污点汇集 | 汇点路径、来源分支、流经标记 |

## 存储审计：按稿件定位采样并办理违规

存储审计页不再把同名键的记录混列后让编辑自行辨认，而是把「稿件 → 审计记录 → 一次采样」作为定位主线：

- **真实采样**：采样台把内容写入 `localStorage` / `sessionStorage` 后，审计动作从存储中**实际读回**键值，体积用 `TextEncoder` 按 UTF-8 计算（纯 ASCII 时等于字符数），并逐笔留档原文、字符数、ASCII 标记、SHA-256/指纹、ISO 采样时间与审计结果。同一稿件 + 同一键的每次采样都是独立审计记录（`SA-xxxx`），按轮次排列、时间各自保留。
- **三层定位**：检索区保留「键名包含」子串查询，并新增「稿件」与「审计记录（`SA-xxxx`/编号，带候选）」定位；结果表每行就是一笔采样，显示稿件、键名、实际体积、采样时间、状态。
- **从采样登记违规**：行内「登记违规」进入登记页，登记页在打开时深拷贝锁定该笔采样；编辑保持页面打开、不另行选择采样即可直接提交。事件只复制这一笔采样的体积与时刻作为正式证据快照，同稿件的后续重采不会替换它。
- **下一班复查与 100 字节门禁**：事件进入「待确认」；复查必须留下复查记录（值班人、意见、证据体积、阈值 100、结论）。正式证据 ≥ 100 字节时「确认违规事件」可用，确认后证据锁定，之后再做审计也不能改写；< 100 字节时复查记录保留，确认按钮禁用且服务层再次硬拦截，不能按超限事件确认。
- **回查与隔离**：事件详情的「采样回查」按稿件 + 键列出原发现与历次重采的实际原文和各自审计结果，并标记事件正式关联的那一笔；同名键在其它稿件下的记录单独列示，不进入回查组。
- **跨标签交叠**：数据仍写在 `script-guard-desk:entries`，每次读改写都基于 localStorage 最新值并监听 `storage` 事件；A 标签打开登记页、B 标签改内容重采互不覆盖。

### 首开性能与 720 条压测

`vite preview` 内置 gzip 压缩，并通过 `vite.config.ts` 的预览中间件把 `/storage` 指向轻量独立入口 `storage.html`（原生 DOM + 框架无关的 `src/storage-audit`、`src/violation` 领域层，不加载 Vue / vue-router / 其它模块）；Vue 工作台侧的 `/storage` 路由仍保留同构页面。列表分页（每页 50）+ O(n) 子串过滤。

用关闭缓存的 Chromium、gzip 生产预览、播种 720 条记录实测（`verify/verify-all.cjs`）：

- 开页到第一次键名查询（命中 720 条）结果出现约 0.13 s；
- 累计 JavaScript 传输：CDP `encodedDataLength` 合计 **17 300 B**，Resource Timing `encodedBodySize` 合计 **15 867 B**，均低于 **45 000 B** 阈值（主入口 gzip 9 891 B + 共享领域 chunk 2 816/2 047 B + preload polyfill 711 B）。

### 自检复现

```bash
cd frontend && npm run build
npm run preview -- --host 127.0.0.1 --port 4173   # 另开终端
cd /workspace
PLAYWRIGHT_BROWSERS_PATH=/opt/s11-playwright-browsers node verify/verify-all.cjs
PLAYWRIGHT_BROWSERS_PATH=/opt/s11-playwright-browsers node verify/verify-vue.cjs
```

`verify-all.cjs` 覆盖 720 条性能预算、交叠重采（120 B 首采 / 40 B 重采 / 另一稿件同名 48 B）全链路与 48 B 小清单的 <100 阻断分支；`verify-vue.cjs` 覆盖经 Vue 工作台侧边栏进入的同构链路。截图与 `results.json`、运行日志在 `verify/`。页面也暴露 `window.__STORAGE_DESK__` / `window.__STORAGE_AUDIT__` / `window.__VIOLATION_DESK__` 自动化钩子。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `script-guard-desk:entries` 这一项，或调用 `resetModule(模块)`。
