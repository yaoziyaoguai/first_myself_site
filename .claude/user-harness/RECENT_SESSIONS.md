# RECENT_SESSIONS.md

> **User-Defined Harness File**  
> 不是 Claude Code 默认系统文件，而是用户自定义的仓库级记忆机制。  
> **职责**：存储**最近 5 条** session 记录，滑动窗口，不是永久归档。

---

## Roll-up 规则

**当本条数超过 5 条时**：
1. 取最旧的一条
2. 判断哪些信息仍影响当前项目现状
3. 将这些有效信息提炼到 `STATUS.md`
4. 删除这条最旧记录
5. 保持 5 条

**可进入 STATUS.md 的内容**：
- 当前主线任务变化
- 当前 blockers 变化
- 新的关键决策且仍然有效
- 新的关键成果且改变了项目状态

**不应进入 STATUS.md 的内容**：
- 纯过程性细节
- 一次性调试过程
- 已失效的临时问题
- 只对当次 session 有意义的细节

---

## Session 记录模板

```
### YYYY-MM-DD Session

**目标**：（本次要解决的问题）

**完成**：（实际完成的内容）

**改动**：（修改了哪些文件）

**遗留**：（未解决的问题）

**下一步**：（建议的后续行动）

**对当前状态的影响**：（是否改变了项目现状）
```

---

## 最近 Sessions（从新到旧）

### 2026-12-11 Session-019

线上试用复现了归档点击后只更新地址栏的问题。归档现在只向 History API 传递应用自己的返回位置，让 Next.js 发布标签、关键词、分页和视图变化。页脚和文章内的 RSS 入口在新标签页打开订阅源。文章正文按附件元数据输出图片尺寸，评论表单补齐字段名。

构建任务使用 PostgreSQL 15、26 篇合成文章和真实 Chrome，通过点击和触屏操作检查筛选、空结果、合集、翻页、后退和 RSS XML。原始线上试用报告保存在本地 `output/playwright/live-trial-20261211/`。

### 2026-12-09 Session-018

**目标**：在不削弱任何 CSP / `sandbox="allow-scripts"` / 数据库不可变引用门禁的前提下，完成全站全局性能与稳健性极致优化、打通 Markdown 插入交互 HTML 全链路闭环，并将独立对抗式审阅检出的 P0 → P1 → P2 问题与 7 类单测盲区 100% 收口验证。

**完成**：
- **交互 HTML 预检核心、CRLF 坐标系对齐与后台状态机加固**：抽取无 Node 原生依赖的 `profileCore.ts`（结构化拆分 `normalizations` 与 `adaptations`，通过 `/^\uFEFF+/` 与规范化后空字节拦截保证纯 BOM / 多 BOM 前后端 100% 一致，且生产包校验确认 `parse5` / `css-tree` 零泄漏至前台访客组件）；`MarkdownPreviewField` 入口统一按 LF 归一化，`uploadAndInsert` 统一基于 `normalizedMarkdown` 切片，彻底消除 CRLF 正文插入腰斩与「定位源码」偏移漂移；`InteractiveInsertPanel` 引入派生 `effectiveMode` 并在 `resetAll` 中归位 `setMode("insert")` 防止删光 Marker 后死锁或重新插入回弹空标题替换态，引入单调序号 `preflightSeqRef` 消除异步选文件竞态，补齐 `copyFence` 卸载定时器清理并移除 `interactive.ts` 零引用导出 `insertOffsetForCursor`。
- **后台双栏预览与前台沙箱双主题 + 无棘轮自适应高度协议**：基于既有 `passNode: true` 的 `node.position` 透传 `data-source-offset`（零侵入保持 `ast.ts` 原貌），在 `MarkdownPreviewField/styles.css` 补齐完整沙箱预览与 `mode="preview"` 纵向放大样式；前台 `InteractiveHtmlEmbed` 保持 `sandbox="allow-scripts"`，单向广播 `host-theme`，严格按 `event.source` 接收 `interactive-resize`（`260..1400px`），以 CSS `calc(var(--interactive-reported-height) + 2px)` 补偿上下 1px 边框消除 2px 常驻溢出，并加入 StrictMode 纯净的 `rAF` 合并与 1 秒窗口超 16 次跳变触发 2 秒冷却自动恢复熔断；两份标杆图解校验 `event.source === window.parent` 并改测 `Math.ceil(document.body.getBoundingClientRect().height)` 彻底解决 `<details>` 收起后的高度棘轮锁死。
- **全站性能、Latin 子集自托管字体、零深拷贝缓存预算与 $O(1)$ 限流淘汰**：将自托管字体升级为官方 Latin 子集可变 WOFF2（`Geist-Latin.woff2` 28,356 B / 27.7 KiB 预加载、`GeistMono-Latin.woff2` 31,288 B / 30.6 KiB 按需加载，带显式 `unicode-range`），较全字符集体积直降 51.5%；移除 `MarkdownArticle` 与 `articlePresentation` 全部 `structuredClone` 全树深拷贝，改为顶层按需浅克隆 + 双重容量预算（文章树 16 篇 / 384 KiB Markdown，Shiki 256 条 / 512 KiB 源码）；非合集文章详情页将 `findArticleIndexForViewer(null)` 放回首轮 `Promise.all` 消除串行 RTT；移除 `rateLimit.ts` 满容（10,000 条）时的 `force = true` 全表扫描旁路，恢复 60 秒节流 + $O(1)$ 队头 LRU 淘汰（2,000 次满容溢出写入实测 `< 15ms`）；补齐 `SpotlightSurfaces` 卸载 `cancelAnimationFrame` 清理并还原 `Navbar.tsx` 无关格式差异。
- **验证门禁**：ESLint 0 error、CI TypeScript `tsc --noEmit -p tsconfig.ci.json` 零错误、`perf-tools` 20/20 通过、常规 Vitest 109 个测试文件 / 996 项测试全绿（全部审计盲区覆盖）、完全离线 `next build --webpack` 生产构建与包隔离核验全部通过。

**改动**：`src/lib/interactive-html/{profileCore,profile}.ts`、`src/components/{InteractiveHtmlEmbed,MarkdownArticle,AnalyticsTracker,Navbar,SpotlightSurfaces}.tsx`、`src/payload/fields/MarkdownPreviewField/{index,InteractiveInsertPanel,interactive,styles.css}`、`src/lib/{articlePresentation,rateLimit}.ts`、`app/(main)/{layout,blog/[slug]/page}.tsx`、`app/globals.css`、`src/assets/fonts/{Geist-Latin.woff2,GeistMono-Latin.woff2,LICENSE.txt}`、`docs/article-updates/governance-longform-03/interactive/*.html`、`__tests__/**`、`DESIGN.md`、`STATUS.md`、`RECENT_SESSIONS.md`。保留在本地工作树，未推送或部署。

**遗留**：本机未启动 PostgreSQL 实例，28 条 `.postgres.test.ts` 条件跳过（将在 CI 或本地数据库启动后跑真库验证）；线上已有文章的交互 HTML 如需切换新版双主题样式，需按既有发布 Skill 单独上传新 SHA 版本。

**下一步**：由用户在本地审阅 diff 后决定是否提交分支、发起 PR 并走 GitHub Actions CI + 阿里云部署流程。

**对当前状态的影响**：本地工作树完成全局优化、字体自托管与交互 HTML 全链路升级；最旧 Session-013 的有效架构事实已完整保留在 `STATUS.md`，本文件继续维持 5 条记录。

### 2026-11-22 Session-017

**目标**：按 Field Notes UI/UX 审计修复阅读、发现、缓存、写接口和运维问题，以本地分支交付。

**完成**：稳定 Markdown 锚点、单次 AST 渲染和后台互动块状态。实现代码复制、双层目录、阅读进度、图片灯箱和可滚动表格。归档组合搜索、相似文章、项目互链、篇末互动、中文异常恢复与 PNG/RSS 已接入。新增作者角色、项目关系和 Payload 密码重置时间戳迁移。独立候选容器检查、单次生产切换、异地备份钩子与外部 TLS 探针已经写入仓库。

**验证**：ESLint、TypeScript、生产构建、普通 Vitest 970 项、PostgreSQL 专项 39 项、性能工具 20 项通过。归档恢复修复后重新构建，通过归档专项 13 项及深滚动浏览器验证。隔离库验证旧版表结构迁移、具名回复、作者印章、行内删除和点赞。Chromium 1440px、390px 以及性能和 RSS 证据见 `.local/field-notes-ui-ux/evidence/`。

**发布复核**：用户确认采用首图默认优先级，并授权提交、合入和生产部署。最终构建补齐前台用户类型契约，清理了显示成功的兜底和重复备份。完整本地检查通过。生产验证以本次 CI/CD 记录为准。

**遗留**：密钥轮换和 OSS 启用仍需单独配置。完整 npm 依赖图仍有开发工具告警。夜间模式属于审计可选项，本轮采用暖纸主题。

**对当前状态的影响**：建立本地候选及验收证据。历史交互 HTML 执行协议继续由 `docs/plans/2026-10-21-interactive-html-execution-package.md` 维护。

### 2026-11-06 Session-016

**目标**：修复交付可靠性文章互动只换文案、关键内容被裁切、放大不增宽的问题；本轮修复后提交 / 推送，不复用历史合并部署或生产内容发布授权。

**完成**：
- 使用 dev_co 保持范围，由 compose-ui-kit 承接现有 UI；沿用纸色 / 品牌蓝与原生 HTML / SVG，不加 UI、动画或第三方依赖，不改安全 profile
- 两块互动分别实现按时点重算的三层交付证据、跨日链的有条件逐步执行与同轮真实闭环；可回退、重置、查看依据，明确合成数据，不输出生产操作指令
- 共享容器工具栏前置、原位宽屏展开、视口变化重算与收回清理；不搬动 / 重建 iframe，不增加 postMessage 或 same-origin 权限。手机关键结论和操作前置，修正平板展开变窄
- 常规 Vitest 103 文件 / 979 项通过、28 条真库条件跳过；针对性 23 项、ESLint、非增量 TypeScript、production build、AST-only graphify 更新通过
- 既有隔离 PostgreSQL 库仅新建本轮 local-only ID 35，真实资源 repository 上传两块合成内容；Chromium 1440 / 768 / 390px 完成场景、键盘滑块、播放暂停、初始化阻塞、依赖执行、宽屏 / resize / Escape、同 iframe / 状态保留与沙箱隔离验证，无横向溢出、零页面 / 控制台错误；截图已查看
- 全局发布 Skill 增加互动成品检查，43 项 Python 测试、结构检查与便携补丁检查通过；Claude 原有 symlink 保持。离线 plan 成功，公开 API 比对确认除两处 marker 与说明外文章未变，没有登录或写入生产 CMS

**改动**：`InteractiveHtmlEmbed.tsx`、局部 CSS、组件 / HTML 行为测试、文章更新包、现有设计 / 测试 / 状态文档。全局 Skill 在仓库外，Git 内携带可审查补丁，不会随 Actions 自动安装到其他电脑。截图 / 报告在 `output/playwright/interactive-quality-20261106/`，本机脚本 / 日志在 `.local/interactive-quality-20261106/`。

**首轮遗留**：当时只证明本地候选，未验证生产；验收曾有启动等待超时与过早读尺寸，不记为通过，核对引用和尺寸后完整重跑，不放宽门禁。此边界随后由用户明确上线授权替代，生产结果见下段。本轮 Firefox / WebKit、实体设备、完整屏幕阅读器与后台布局仍未运行。

**后续授权与执行**：PR #72 已通过所有检查并合入 `c6671aa`，Run 42228171785 完成阿里云部署（Deploy Job 4 分 55 秒）。容器 revision / healthy、公网 ready、真实 Agent 代码 canary 通过。Skill 更新原文章 ID 43，两块资源上传并逐字回读，匿名 SHA / CSP / old refs 404 验证通过；原日期、合集等 metadata 与其他正文不变。正式站 Chromium 三视口交互通过，查看手机截图发现固定机器人入口遮图，因此只补窄屏展开时入口避让、收回恢复，不改历史、模型或数据。补丁与发布记录走同一 GitHub 流程，最终证据固定在 `output/playwright/interactive-quality-20261106/production/`。

**下一步**：只跟踪窄屏收尾分支与对应生产检查，不重放已完成的合并 / CMS 更新。GitHub 默认分支仍提示 108 个存量依赖告警（本轮未逐项复核或升级）；当前授权不扩展到依赖治理。

**对当前状态的影响**：由独立候选推进到真实部署与文章更新，发现并收窄处理手机浮层集成问题。Session-011 有效事实在 STATUS 与 TESTING_GUIDE 保留，最近记录继续 5 条。

### 2026-10-27 Session-015

**目标**：解决文章合集挤占归档篇幅，切换入口需醒目；不扩展新功能，完成后按 GitHub 流程部署阿里云。

**完成**：复用现有 Base UI 实现「全部文章 / 文章合集」切换，默认文章；合集改为完整标题、两行摘要、篇数 / 进度的整行入口，不重复前三篇目录。查询参数保留视图，面板保留筛选，方向键可操作，旧锚点兼容。管理员创建 / 管理入口权限不变，文章、数据、URL、后台、依赖与部署配置未改。

本地常规 972 项测试通过、28 条真库条件跳过；ESLint、非增量 TypeScript、构建、性能工具自测与 graphify AST 更新通过。32 篇公开文章和 3 个合集的隔离副本完成 Chromium 1440 / 768 / 390px 操作、筛选保留、详情往返、刷新、旧锚点、零 RSC 切换请求、零异常 / 溢出，以及无 JavaScript 文章链接和 canonical 验证。浏览器发现并修复首次挂载旧锚点未同步路由的问题，修复后重新构建、检查和验收。

**改动**：`ArticleArchive`、`SeriesFeature`、归档页、局部 CSS、相关组件测试和既有文档。截图 / 报告在 `output/playwright/series-tabs-20261027/local/`，改前在 `output/playwright/series-audit-20261027/`。

**上线**：PR #70 的 CI Run 40487233585 全绿，squash 合入 `90ef993`；main Run 40488113284 常规 972 项 / PostgreSQL 专项 39 项通过，Deploy Job 6 分钟成功。正式容器 revision 一致且 healthy，公网 ready，部署 canary 返回 `contextMode=article-package`、`codeExcerpt=true`。正式站 Chromium 三视口重测切换 / 筛选保留 / 文章与合集点击返回 / 刷新 / 旧锚点、无 JS 32 条文章链接和 canonical，零页面 / 控制台异常、无整页横向溢出；截图与结果在 `output/playwright/series-tabs-20261027/production/`。本地预览服务已关闭，未中断部署或手改服务器源码。

**遗留**：实体设备和完整屏幕阅读器未运行。本机 PostgreSQL 启动失败源于残留 pid 指向非数据库进程，确认无 postgres 后将陈旧锁文件保留到 `.local/series-tabs-20261027/` 并启动原本地数据库，未改数据库配置。只读进程诊断意外带出现有模型 Key，未写入 Git / 文档或自行轮换；已告知用户并改为仅输出白名单字段，需用户安排轮换。

**下一步**：仅补齐现有发布记录，通过纯文档 PR 收尾；功能交付完成，不继续扩展。

**对当前状态的影响**：归档切换与紧凑合集目录已上线并验收；Session-010 的有效事实已保留到 STATUS 和既有设计 / 验收文档，最近记录仍为 5 条。

---

**总条数**：5/5
**最后更新**：2026-12-11
