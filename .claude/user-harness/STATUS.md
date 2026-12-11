# STATUS.md

> **User-Defined Harness File**
> 当前仍然有效的项目状态快照，不记录临时调试过程。

## 项目基础

- **名称**：个人博客与作品展示站点
- **仓库**：`yaoziyaoguai/first_myself_site`
- **线上地址**：<https://wangjinkun333.me>
- **生产环境**：阿里云 ECS

## 技术栈

- Next.js 16.3（App Router）与 React 19.2
- Payload CMS 3.87
- PostgreSQL 15
- Tailwind CSS 4 与 shadcn/ui
- Docker Compose、Nginx、GitHub Actions

## 当前阶段

12 月 11 日项目模块采用内容版本 3。项目页收录 16 项，首页从后台读取前四项，用查询总数显示项目总量。排序兼顾技术难度、投入与完成度。执笔 Zhibi 仍在开发，暂时仅链接站内介绍。以后在后台为它填写公开链接即可更新入口。项目升级后可继续通过 Payload 调整内容和顺序，后续启动不重复覆盖。

12 月 11 日首页优化以 PR #82 的合并版本 `e78518e` 为基线。仅 `/admin` 及其子路径需要 Payload 的主题提示。公开页面由前台脚本选择主题。首页学习卡片在距视口 600 px 内加载插图，顶部交互可独立加载对应图片。26 篇样本的 Chrome 冷启动请求由 21 降至 17，仍高于旧版首页的 11 条预算。原始对比和截图在本地 `output/playwright/home-speed-20261211/`。

12 月 11 日复核了公开页面、互动缓存和预取。单进程内各路由共享内容版本，Payload 提交后再次失效。登录态的页面快照与个人点赞状态不进入共享缓存。部署增加 Node 实例前需要跨进程失效机制。手机归档保留按需计算搜索文本，移除导致触屏跳转到错误文章的屏外高度估算。

12 月 11 日文章归档修复覆盖标签、搜索、合集切换和分页。CI 用 PostgreSQL 中的样本数据和桌面、触屏 Chrome 检查页面实际变化，并从页脚打开和解析 RSS。此前的依赖修复已随 PR #80 合入 `main`（`63889cd`）。

**全局性能极致优化、交互 HTML 全链路闭环与对抗式审阅 P0–P2 全量收口**（2026-12-09）已随 PR #77 合入 `main`。交互 HTML 抽取无 Node 依赖的 `profileCore.ts`（拆分 `normalizations` 与 `adaptations`，彻底对齐纯 BOM / 多 BOM 前后端规范化，且零泄漏至访客前台组件包），后台上传面板前移本地 UTF-8 / BOM / CRLF / `#am-source` 自动规范化与行号级静态审查，`MarkdownPreviewField` 入口统一按 LF 归一化消除 CRLF 插入切片与源码定位漂移，`InteractiveInsertPanel` 补齐 `effectiveMode` 防死锁（`resetAll` 同步归位 `insert` 杜绝重新插入后回弹空标题替换态）、递增序号 `preflightSeqRef` 异步选文件竞态保护与 `copyFence` 卸载定时器清理，支持拖拽上传、文中 Marker 实时诊断、源码定位、Fence 复制与**原地替换版本 / 仅更新标题说明**；双栏预览基于 `node.position` 透传 `data-source-offset` 双向滚动锚点并适配 `mode="preview"` 原位纵向放大。前台 `InteractiveHtmlEmbed` 保持 `sandbox="allow-scripts"`，单向广播 `host-theme`，严格按 `event.source` 接收 `interactive-resize`（`260..1400px`），配备 `+ 2px` 边框盒模型补偿、`rAF` 同帧合并与 1 秒窗口高频震荡 2 秒冷却熔断（`RESIZE_BURST_MAX_CHANGES = 16`、`RESIZE_COOLDOWN_MS = 2000`）；仓库两份标杆图解升级为 264° 冷钛/曜石双主题、校验 `event.source === window.parent` 并改测 `document.body.getBoundingClientRect().height` 消除收起 `<details>` 高度棘轮锁死。全站将 Geist Sans 与 Geist Mono 切换为官方 Latin 子集可变字体 `next/font/local` 本地自托管（`Geist-Latin.woff2` 27.7 KiB 预加载、`GeistMono-Latin.woff2` 30.6 KiB 按需加载，显式 `unicode-range` 声明，消除构建期跨境网络依赖与首屏字体体积膨胀）；移除 `MarkdownArticle` 与 `articlePresentation` 同步 `structuredClone` 深拷贝，改为顶层浅克隆 + 篇数/字符双重预算 LRU 缓存（文章树 16 篇 / 384 KiB Markdown，Shiki 代码块 256 条 / 512 KiB 源码）；修复非合集文章详情页 `findArticleIndexForViewer` 首轮 `Promise.all` 并行度；修复 `rateLimit.ts` 满容（10,000 条）时绕过 60 秒节流的 $O(N)$ 全表扫描退化，恢复 $O(1)$ 队头 LRU 淘汰；补齐 `SpotlightSurfaces` 卸载 `cancelAnimationFrame` 清理。ESLint 零错误、CI TypeScript 零错误、`perf-tools` 20/20、常规 Vitest 109 个测试文件 / 996 项测试与离线生产构建全部通过。

**独立色系与全栈审计修复**（2026-11-22）落在本地 `codex/precision-monograph`。冷钛/曜石色板分开按钮底色和品牌提示色，目录移除激活底块，Copilot 改为流式正文与左缘拖宽。移动阅读坞取消停滚弹回，顶部灯条和目录读数共用正文进度。沙箱操作收拢到顶栏，归档关键词同时匹配合集及其中的文章，返回筛选绑定当前浏览器历史记录。公开索引沿用按内容标签失效的服务端缓存，HTTP 响应使用 `no-store` 以保留即时撤回。切换到其他路由时清除已中断的归档导航状态。Shiki 初始化失败清除该次 Promise 并抛出原错。后台编辑与前台共用图注、代码栏和表格结构。分享图和设计规范已同步更新。

最终生产构建在同一篇合成长文和 15 组成对慢网、4×CPU、390 × 844 冷缓存测试中，LCP p75 从 1.032 秒到 1.024 秒，CLS p75 均为 0。首页卡片从首帧可见并保留整卡微移，解决淡入版本的移动 Lighthouse 性能 93 分问题。最终桌面、移动首页性能及无障碍均为 100 分。双主题实拍 1440/390 px，次级路由复核 320/768/1440 px，暗色按钮白字对比度 5.17:1，沙箱头部约 95 px，手机停滚 10 秒阅读坞仍收起。后台真实编辑流程核对图注、代码头和表格，页面 JavaScript 传输增量为 981 B，Shiki 留在服务端。Copilot 浏览器布局使用本地模拟回答。ESLint、TypeScript、生产构建、976 项普通 Vitest、39 项 PostgreSQL 专项、20 项性能工具通过。证据见 `.local/field-notes-ui-ux/evidence/precision-audit-browser/` 和 `.local/field-notes-ui-ux/evidence/lcp-precision-audit-final.json`。

**精密工程志本地候选**（2026-11-22）位于 `codex/precision-monograph`，以 `b1eacbe` 为基线。新版接入 Geist 双主题、命令面板、首页 Bento、归档滑动分段器与合集卷宗。长文由服务端生成 Shiki 双主题高亮，阅读器包含目录游标、阅读进度、移动端双联阅读坞、图解沙箱和 Copilot。归档按实际 URL 去重历史条目。Payload 生成类型与开发期结构均通过类型检查。正文首图继续使用浏览器默认优先级、立即加载和异步解码。

使用 390 × 844 视口、150 ms RTT、1.6 Mbps 下载、750 Kbps 上传、4× CPU 节流与冷缓存，对同一篇合成长文跑了 15 组交替对照。Field Notes 与精密工程志的 LCP p75 分别为 1.112 秒和 1.044 秒，CLS p75 均为 0。首页移动端和桌面端 Lighthouse 性能分别为 100 和 100 分。Chromium 验证 320 到 1440 px 的导航与管理员入口，390 和 1440 px 的明暗主题、代码复制、归档后退、冷热启动主题、桌面 Copilot 让位及拖拽、图解 iframe 身份与状态。Copilot 浏览器布局验收使用本地模拟回答。ESLint、TypeScript、生产构建、970 项 Vitest、39 项 PostgreSQL 与 20 项性能工具测试通过。证据保存在 `.local/field-notes-ui-ux/evidence/`。归档滑块实测帧间隔中位数 16.7 ms，减弱动态设置下滑块即时更新。键盘可从命令面板打开文章，首屏聚光灯坐标随指针更新。精密工程志的改动保留在本地工作树。

**Field Notes 生产发布**（2026-11-22）。首图默认优先级版本经 PR #74 合入 `main`，PR #75 复用 Docker 的构建依赖层。第一次部署耗尽构建盘空间，一次重试在镜像解包阶段耗尽磁盘，PostgreSQL 写入中断。移除失败候选镜像和发布构建缓存后，旧版 `d739117` 的健康、首页、归档、文章、项目与 RSS 恢复 200。随后按用户确认清理三个旧版 Video Agent 创作镜像，实际释放 4.73 GB，部署前系统盘可用空间增至 6.30 GB。运行 44992154047 第三次尝试通过 Agent 实际问答检查，并于 15:22 `Asia/Shanghai` 切换到 `b1eacbe383aee6b82ae58a331741c70ec780fb29`。线上 HTTP 和桌面、移动端 Chromium 复核通过，正文首图保留默认优先级、立即加载与异步解码。切换后系统盘可用空间 3.01 GB，Video Agent、PostgreSQL、博客容器均健康。

**本轮工作**（2026-11-22）：`codex/field-notes-ui-ux` 以 `d739117` 为基线实施 Field Notes 审计。归档用公开摘要投影和 URL 搜索、多标签、年份目录。阅读器和后台预览共用一次 Markdown AST 解析，标题锚点沿用 Agent 编号，补齐高亮、复制、图表和目录。交互写入加同源 JSON 边界，作者标识由登录态写入。Payload 3.94.1、Next.js 16.4.6、React 19.2.9 和 Node 22.23.5 已纳入本地候选，新增迁移在旧版 PostgreSQL 表结构验证通过。

本地 30 篇合成样本的归档查询结果从 137,237 降到 9,821 字节。生产构建的 6 个匿名页面缓存命中轮次记录到 0 条 SQL，标签筛选到 DOM 更新 p75 为 2.6 ms，深滚动后的浏览器后退恢复筛选、页数和位置。审计收尾时，移动 Lighthouse LCP 为 1.21 秒、CLS 为 0，5 组成对 slow4G/4×CPU 实验的 LCP p75 为旧版 1.10 秒、候选 1.21 秒。21 KB 样本的高亮后 AST 为 164 KB、解析与着色中位数 9.3 ms，本轮采用单次解析。生产 npm 依赖图为 0 个 high / critical。

长文 LCP 复测沿用同一篇 21,219 字节合成文章、390 × 844 视口、slow4G、4×CPU 和冷浏览器缓存。5 组按原协议复测得到 1.084 → 1.240 秒。最终构建的 15 组交替对照中，旧版、修复前和修复后的 LCP p75 分别为 1.132、1.256、1.124 秒，修复后 CLS p75 为 0。LCP 元素是文章标题。列表样式由使用它的页面加载，Blog Agent 样式随现有开关加载，正文首图继续立即加载和异步解码，资源优先级改为低。样式表传输从 20,675 字节降到 15,499 字节，中位完成时间从 1,012 ms 提前到 865 ms。390 px 和 1440 px 的列表布局、Agent 面板和图片灯箱通过 Chromium 验证。启用 Agent 的 6 组对照中，LCP p75 从 1.264 秒降到 1.112 秒。生产构建先生成 Payload 类型后通过，普通 Vitest 970 项通过。原始对照和功能检查分别见 `.local/field-notes-ui-ux/evidence/lcp-verified.json` 和 `.local/field-notes-ui-ux/evidence/lcp-css-smoke.json`。

随后用同一篇长文和相同节流条件测试 CSS 拆分加首图默认优先级。低优先级版和默认版实际传输的首屏 CSS 都是 15,499 字节。15 组交替对照的 LCP p75 为旧版 1.100 秒、低优先级版 1.092 秒、默认版 1.136 秒。默认版在 14 组里晚于低优先级版，首图完成中位数从 2.026 秒提前到 1.381 秒。当时按 LCP 优先的条件保留低优先级。原始数据见 `.local/field-notes-ui-ux/evidence/lcp-default-priority.json`。

用户随后接受这次对照的 44 ms LCP 差值，优先缩短首图加载。工作区已移除首图的显式优先级，保留 CSS 拆分、`loading="eager"` 和 `decoding="async"`。应用后用同一篇长文和相同条件完成 15 组对照，LCP p75 为旧版 1.076 秒、低优先级版 1.060 秒、默认版 1.088 秒。默认版首图完成中位数从 2.026 秒提前到 1.391 秒，CLS p75 为 0。两版首屏 CSS 产物逐字节一致。生产构建、改动文件 ESLint 和 29 项相关测试通过。原始数据见 `.local/field-notes-ui-ux/evidence/lcp-default-applied.json`。

发布前复核修正了 Payload 未生成类型时的前台用户契约，收紧了代码复制、阅读导航和站点配置写入的错误处理。维护任务每次执行一次备份。最终生产构建、ESLint、970 项 Vitest、39 项 PostgreSQL 专项和 20 项性能工具测试通过。Chromium 的 1440 px 与 390 px 流程通过归档后退、目录、代码复制、灯箱和匿名私密文章 404。HTTP 检查通过默认首图优先级、PNG 分享图、RSS 分类和开发初始化接口的 GET 405。

本轮已获授权按 GitHub PR 和 CI/CD 发布。发布脚本先验独立候选，再进行一次 app 切换，生产结果以对应的 GitHub Actions 运行记录为准。定时维护已具备每日备份和 GitHub runner 公网 HTTPS 探针。密钥轮换和 OSS 启用仍需单独配置。验收材料在 `.local/field-notes-ui-ux/evidence/`。

**本轮工作**（2026-11-06）：改善文章互动解释质量，不是放宽任意 HTML 托管。独立分支 `codex/interactive-explainer-quality` 重做交付可靠性文章的两个互动包，按时间分别计算运行 / 产出 / 消费证据，以业务日期链与真实有向闭环展示依赖；均为合成教学数据。共享容器工具栏上移，宽屏原位展开最多 1120px、不比原宽度窄，手机关键操作 / 结论前置，保留 iframe 与沙箱权限。发布 Skill 仅增加成品检查要求，Claude 继续共用 symlink；便携补丁与文章源包在 `docs/article-updates/governance-longform-03/`。

用户随后明确授权“合并、部署上线”，替代首轮仅提交 / 推送的边界。PR #72 已合入 `c6671aa06f2281ad78cba7f90155c25d47509116`，Run 42228171785 成功部署阿里云，Deploy Job 4 分 55 秒；容器 revision 一致且 healthy，公网健康 ready，部署 canary 含代码 / 文章包引用。发布 Skill 已更新原文章 ID 43 的两个互动资源，认证与匿名回读通过；正文除两处 marker 与说明外不变，原发布日期、标签、媒体、合集及顺序保留，旧引用匿名 404。没有新建文章或改变 RAG 边界。

正式站 Chromium 三视口功能流程通过；手机截图另发现机器人遮挡图中文字，收尾仅增加窄屏展开时临时避让入口、收回恢复的 CSS，不销毁 Agent / 历史或 iframe。本地重测使用显示 Agent 的隔离预览，不靠无机器人页面代替集成验收；最终对应收尾 PR 与生产报告在 `output/playwright/interactive-quality-20261106/production/`。不得因接手旧边界记录而重复合并 / 部署或再次发布 ID 43。以下为此前生产基线。

**本轮交付**（2026-10-27）：文章归档默认展示全部文章，标题下方用醒目双选项切换文章 / 合集；合集改为紧凑目录，保留现有详情、URL、内容、权限与主题筛选。PR #70 已全绿合入 `main`（`90ef993be38f196fff1b534c0c74cd5b968e3c43`），Run 40488113284 成功部署阿里云，Deploy Job 6 分钟。容器 revision 一致且 healthy，公网健康接口 ready，部署 Agent canary 含文章包 / 代码引用。CI 常规 972 项通过、28 条真库条件另跑，PostgreSQL 专项 39 项通过。正式站 Chromium 1440 / 768 / 390px 完成切换、筛选保留、文章 / 合集点击返回、刷新、旧锚点和无溢出 / 零错误验收，截图与报告在 `output/playwright/series-tabs-20261027/production/`。没有新增依赖、后台功能、部署配置或生产内容写入。

**当前交付**（2026-10-22）：文章内交互 HTML 已通过 PR #68 合入 `main`（`ea1e527c7a9f1dbdb446804c7101063e9692ab55`），并经两次 GitHub Actions 完成阿里云上线。Run 39721714408 首次部署/迁移且保持关闭；同镜像回环候选验证通过后，Run 39726180969 应用 `BLOG_INTERACTIVE_HTML_ENABLED=true`。最终容器 healthy、revision 一致，HTML 与原有 Agent 开关均 true；部署 canary 返回代码与文章包引用。没有直接在服务器修改应用源码或中断部署。

能力包含严格 marker/HTML profile、文章绑定不可变 PostgreSQL 存储、管理/view/preview API、CMS 与 Agent 索引事务门禁、前后台点击启动/保留状态/停止、后台上传插入、Agent 可见文案投影，以及全局发布 Skill 的 plan/draft/resume/publish/update-published。HTML 不放入 Media、`public/` 或 RAG，也不授予 same-origin、表单、弹窗或顶层导航权限。生成器公开副本仍须审查隐藏数据，不是任意网页托管。

发布证据：CI 常规 969 项通过（28 条真库条件项另跑），PostgreSQL 15 专项 10 文件/39 项通过；ESLint、非增量类型检查和生产构建通过。隔离备份恢复保留字节、归属和不可变触发器，3 个本轮临时库已清理。Skill 43 项通过，Codex/Claude 共用 symlink 保持，真实生产 draft/resume/publish/update-published/回读通过，日期/合集等元数据不变。生产 Chromium/Firefox/WebKit × 1440/390px 交互、状态保留、隔离、无溢出和零控制台错误通过；新版本现有首页/筛选/代码文章/目录/返回列表回归通过。其他本地视口、后台与失败路径证据见 TESTING_GUIDE。临时文章 ID 33 已恢复 draft/private，匿名文章与 HTML 都 404，公开列表仍为 28 篇；临时验证容器、转发和本地服务均已关闭。

**前一次应用交付**（2026-10-09）：用户进一步授权合并、部署文章 Agent 最小交互改进，替代此前只提交 / 推送的边界。PR #66 已合入 `main`（`2ad23a9148513b93ef775cb515287ac12e0af6f9`），GitHub Actions Run 37911247296 成功部署阿里云；生产容器 revision 一致且 `healthy`，公网健康接口为 `ready`。桌面 / 手机交互与两轮真实问答已完成当时的生产验收。仅修改会话跟随、输入框和响应式焦点 / 滚动管理，不改变内容、API、检索、缓存、依赖或部署方式。

**最近生产基线**（2026-10-03 已验证）：8 篇旧文已完成改写，包含综述中 2 个内部飞书链接和内部数据表述的清理；原子正文 / 索引更新通过 PR #63 上线。UI/UX 改版通过 PR #64 上线，应用 revision `8da380e93f342fad577e32886659260cf9c95396`、Actions Run 37076629022。目录、筛选、合集往返、Agent 缩放、代码引用和历史保留已完成当时的生产验收，不作为本轮新改动已上线的证明。

**阶段**：核心内容、文章合集、互动、运营统计、单文章 Blog Agent、访客内容缓存和 GitHub → 阿里云部署链路均已上线，性能与部署链路优化已完成生产收口。

**定位**：以低调的方式记录数据工程、AI 评测和 Agent 系统的学习、实验与转型过程。

## 当前整体状态

| 模块 | 状态 |
| --- | --- |
| 首页、关于、联系和站点信息 | 已由 Payload 配置，仓库默认值只作空值兜底 |
| 最近在学习 | 后台“首页与最近学习”可维护 |
| 项目与实验 | 后台可维护标题、描述、标签、亮点、排序和外部链接 |
| Blog | Markdown、GFM、图片、可见性和文章合集已上线；归档默认文章，醒目双选项切换紧凑合集目录，保留主题筛选；2026-10-27 匿名列表为 32 篇 / 3 合集 |
| Markdown 编辑器 | 双栏预览和基于内容锚点的双向滚动同步已上线验证 |
| 评论与点赞 | 受控公开接口、匿名 HMAC 身份和权限隔离已上线 |
| 访问统计 | 后台可查看访问、估算访客、有效停留、阅读深度和热门页面 |
| 内容发布 Skill | Codex/Claude 共用全局 `publish-site-article`，支持 Markdown、图片与经审查的交互 HTML；默认私有草稿，公开仍需明确确认；普通内容更新也保留原发布元数据 |
| 文章交互 HTML | PR #68 已部署并启用，真实生产三浏览器桌面/手机与撤回验收通过；单个 512 KiB、每篇最多 4 个块 |
| Blog Agent UI | PR #66 已上线：阅读中不强拉新回答、2–6 行输入框与快捷发送、移动端模态焦点 / 背景滚动管理；保留按文章保存会话历史和调整面板大小 |
| Blog 内 RAG | 当前文章 Markdown 为基线；可选文章包补充同一 Blog 的代码、文档、数据和图片说明 |
| Agent 安全 | 不跨 Blog；服务端 Key、持久化配额、并发限制、无证据拒答和紧急双开关已实现 |
| 访客内容缓存 | 仅缓存公开且已发布内容，登录态始终直查；公开内容撤回或删除时失效失败会阻止写入 |
| 性能测量 | `perf/` 已提供 fail-closed 的真实导航基准与棘轮；生产 fast4g 绝对基线已留档 |
| SEO / 发现 | sitemap、RSS、canonical metadata 和 ICP 备案页脚已上线 |
| 测试 | 2026-10-27 CI 常规 972 项通过、28 条真库条件另跑，PostgreSQL 专项 39 项通过；归档 Chromium 三视口生产验收通过。交互 HTML / Skill 的历史独立验证仍见 TESTING_GUIDE，不把它们当作本轮全量重测 |
| 部署 | PR → CI → main → 阿里云串行部署；GitHub 仅传约 1.35 MB 的校验 Git bundle，阿里云使用 BuildKit、国内镜像源和缓存构建带 revision 标签的候选镜像；保留备份、迁移、Agent canary、健康检查及应用镜像回滚，纯文档变更可跳过重建；数据库恢复仍需人工处理 |

## 当前 Blockers

2026-11-06 首次生产发布与文章更新已完成。收尾范围只有发现的窄屏图解 / Agent 入口遮挡：沿用既有 1280px 断点，在展开时临时避让入口，收回恢复；当前分支同时同步已有发布记录。最终状态以该分支 Actions 与生产报告为准，不能把首轮功能通过冒充遮挡修复验收。本轮 Firefox / WebKit、实体设备、完整屏幕阅读器与后台布局未运行；本地隔离库 ID 35 不是线上 ID 43。

本轮归档功能没有未解决的上线阻塞，正式站三视口点击验收通过，本地临时预览已关闭。生产证据见 `output/playwright/series-tabs-20261027/production/report.json`；本轮没有发布 / 修改生产文章。实体设备与完整屏幕阅读器未运行。后续只以纯文档 PR 收尾，不再改应用或依赖。

2026-10-22 的交互 HTML 临时文章 `interactive-html-release-check-20261022`（ID 33）在当轮验收后恢复私有草稿；当轮报告 / 截图仍在 `.local/interactive-html-release/` 和 `output/playwright/interactive-html-production-20261022/`，本轮没有重复运行全部 HTML / Skill 验收。

2026-10-22 已验证生产 Nginx 的 512 KiB 接受、超出 1 字节的 413、最终 CSP/缓存/索引/嵌入响应头、匿名当前引用门禁与撤回。当轮隔离数据库备份恢复不等于生产库恢复演练。根目录遗留未跟踪自动生成 `payload-types.ts` 与正式声明冲突，已完整移至 `.local/interactive-html-release/payload-types.generated.ts.txt` 保留，不要恢复到根目录。服务器 origin 跟踪引用陈旧，不得据 ahead 计数重置源码。

历史 Agent 验收（2026-10-09）：两轮非缓存回答含代码，阅读位置不被强拉，草稿/历史与 GitHub 返回保持，引用进入固定提交；详见 Session-011，不把它当作本轮重新执行的全量 Agent UI 测试。2026-10-22 两次部署各执行真实文章包/代码 canary，未改模型或检索策略；2026-10-27 部署 canary 同样通过。

仍需持续关注：

- 2026-10-22 交互 HTML 首次 Deploy Job 39 分 38 秒（需要重建依赖和应用），镜像 302,735,894 字节；同提交启用开关的 Deploy Job 为 3 分 35 秒，服务器构建各层 CACHED。2026-10-27 UI Deploy Job 6 分钟；保留原构建/备份/迁移/健康/回滚流程，不把单次耗时当作性能提升结论
- 真实回答正文把片段估为“约 90–95 行”，实际是 96–100 行；服务端固定引用 `L80-L119` 正确且覆盖该代码。自然语言细分行号仍可能不准确，本轮未修改模型 / 检索策略
- 跨版本切换期间，预先打开的浏览器曾有 1 次 analytics 请求返回 502；切换后的新浏览器验收为零错误，不把现有单容器切换描述为零停机
- 本地移动端 Lighthouse：主页 98/100/100/100，代表文章 92/100/100/100（性能/可访问性/最佳实践/SEO）；文章模拟慢网 LCP 3.2 秒，不能把单次本地测量当作生产性能或全部 WCAG 人工验收
- 证书续期和 Nginx 配置在服务器层，不由本仓库管理
- 备份尚未自动复制到 ECS 之外，也没有定期恢复演练
- 尚未接入独立的外部 uptime monitoring
- 进程内限流不适合未来的多实例部署
- 2026-11-06 推送时 GitHub 提示默认分支有 108 个依赖告警（13 critical、32 high、51 moderate、12 low），替代 2026-10-22 的 78 条快照。本轮没有依赖变更，也未逐项复核这些告警，不能据此断言实际可利用性或把数量变化归因于本次修复；仍需另行按可利用性与回归风险分批治理
- 对话中使用过的模型 API Key 应在上线稳定后轮换
- 2026-10-27 只读进程诊断意外输出了部署 shell 参数中的现有模型 Key；未写入代码、文档或 Git，也未擅自轮换。生产诊断不得输出原始进程 args / 环境，只列 `comm` 或显式白名单健康字段；应由用户安排轮换受影响的 Key

## 下一步建议

本轮：按用户已有上线授权完成窄屏避让收尾与对应生产检查；对照当前 GitHub PR / report 判断是否已完成，不重放已确认的合并或 CMS 更新，不扩展平台能力。

0. 后续用既有发布 Skill 上传经审查的互动内容，默认私有草稿；内容发布不需要再次构建网站
1. 对当前 Dependabot 告警做分层复核和小批量升级，避免无验证的依赖大扫除
2. 配置异地备份、恢复演练和低维护成本的 uptime / TLS 监控
3. 持续通过全局发布 Skill 发布文章，并为需要代码问答的文章维护同 Blog 材料包
4. 在 Google Search Console 与百度搜索资源平台持续观察抓取和收录状态
5. 轮换曾在对话中使用过的模型 API Key

## 重要决策与约束

- 个人定位强调“学习和转型”，不做夸大的专家包装
- 生产代码不在服务器直接修改，始终走 GitHub PR 和部署工作流
- 生产部署只传校验后的 Git bundle，不再跨境传完整 Docker 镜像；镜像在阿里云本地构建并用 commit revision 校验，纯文档变更依据线上 revision 的完整差异决定是否跳过
- 内容上传默认草稿且私有，公开发布需要单独明确确认
- CMS 已编辑内容优先，迁移和兜底不能覆盖用户数据
- 访问统计无 Cookie，并尊重 DNT/GPC
- Nginx 必须覆盖代理身份头，应用端口不能直接暴露公网
- Agent 的问题、检索、引用和数据上下文必须限制在当前 Blog，不能跨文章
- Markdown 永远是基础上下文；可选文章包仅离线发布，不实时连接本地 Codex
- 已发布文字可与 ready Agent package 原子更新；保留已审核的 GitHub 固定提交和 source hash，标题/摘要/正文参与新版本 hash，失败保留旧正文和旧索引
- Agent 的模型 Key 只在服务端，功能开关默认关闭，无足够证据时拒答
- 文章交互 HTML 只存在文章绑定不可变私有表和精确 view/preview 响应；开关默认关闭，读取每次重查当前文章权限和引用，不进入 RAG，不授予 same-origin/网络/表单/弹窗/顶层跳转
- 访客缓存只允许公开、已发布内容进入；登录态绕过缓存，Payload 查询继续使用 `overrideAccess: false`
- 文章跳转反馈使用 `useLinkStatus`，保留 `prefetch={false}` 和真实 404；不为加载反馈引入会把 404 流式化为 200 的 loading 路由（Session-007 roll-up）
- 已确认同机其他项目构建会拖慢 ECS 部署；后续应先核实资源竞争/错峰，不把慢部署都归因于约 298 MB 镜像（Session-007 roll-up）
- 从公开状态撤回或删除内容时，缓存失效必须 fail closed；普通内容更新允许告警并由短 TTL 兜底
- 项目记忆继续只使用 `STATUS.md` 与 `RECENT_SESSIONS.md`；后者固定保留最近 5 条并将仍有效事实滚入前者
- 2026-09-30 性能收口的 fast4g 生产绝对基线：主页 / 列表 / 长文 TTFB p75 为 528.2 / 683.5 / 1338.1ms；不同测量协议和时段不能据此宣称严格前后提升。旧仓库清理的恢复归档在工作区外 `repo-archives/first_myself_site-cleanup-20260930T143408+0800`，未在本轮删除。

## 常用命令

```bash
npm run dev
npm run lint
npx tsc --noEmit -p tsconfig.ci.json
npm test
npm run build
npm run payload -- run payload.config.ts
```

**最后更新**：2026-12-11
**更新说明**：记录 PR #72 的阿里云部署、ID 43 内容更新、正式站验证与窄屏避让收尾；首轮仅提交 / 推送边界已被用户明确上线授权替代。Session-011 的有效 Agent 基线仍保留，不作为本轮重新测试的证明。
