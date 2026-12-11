export type Direction = { label: string };
export type ContentCard = { title: string; description: string };
export type TechGroup = { category: string; items: string };
export type ContactMethod = {
  title: string;
  value: string;
  description?: string;
  href: string;
};

export type ProjectSummary = {
  id: string;
  title: string;
  slug: string;
  role: string;
  period: string;
  description: string;
  href: string | null;
  tags: { tag: string }[];
  highlights: { text: string }[];
};

export const SITE_URL = "https://wangjinkun333.me";

export const siteDefaults = {
  identity: {
    name: "Jinkun Wang",
    nameShort: "Jinkun",
    email: "wangjinkun333@gmail.com",
    role: "数据工程师，正在学习 AI 评测与 Agent 系统。",
    bio: "记录从数据工程出发，学习 AI 评测、Agent 工程与可靠系统构建的过程。",
  },
  home: {
    directions: [
      { label: "数据工程" },
      { label: "AI 评测" },
      { label: "Agent 系统" },
    ] satisfies Direction[],
    learningAreas: [
      {
        title: "可靠的数据基础",
        description: "继续打磨数据建模、数据质量与可观测性，让 AI 实验建立在可信的数据之上。",
      },
      {
        title: "可复现的评测",
        description: "学习把主观体验变成可重复的测试、数据集和反馈循环。",
      },
      {
        title: "可控的 Agent",
        description: "通过小项目理解上下文、工具、记忆、权限与失败恢复之间的关系。",
      },
    ] satisfies ContentCard[],
  },
  about: {
    introText:
      "我主要从事数据工程相关工作，也在通过写作和小项目学习 AI 评测与 Agent 系统。这个网站用来记录其中的实践、困惑和阶段性理解。",
    workDirections: [
      {
        title: "数据工程",
        description: "关注数据建模、任务编排、数据质量与稳定交付。",
      },
      {
        title: "AI 评测",
        description: "学习构建可复现的用例、指标和回归检查，让改进有证据可循。",
      },
      {
        title: "Agent 工程",
        description: "探索工具调用、上下文管理、记忆与安全边界等工程问题。",
      },
    ] satisfies ContentCard[],
    techStack: [
      { category: "数据", items: "SQL, PostgreSQL, 数据建模" },
      { category: "应用", items: "TypeScript, Python, Next.js" },
      { category: "AI 实践", items: "Evaluation, Agents, Context Engineering" },
    ] satisfies TechGroup[],
    focusAreas: [
      {
        title: "结果如何被验证",
        description: "不只关注模型能否给出答案，也关注答案是否稳定、可追踪、可复现。",
      },
      {
        title: "系统如何安全失败",
        description: "关注权限、超时、重试、检查点和人工介入如何共同降低失控风险。",
      },
    ] satisfies ContentCard[],
  },
  projects: [
    {
      id: "default-data-agent",
      title: "Data Agent",
      slug: "data-agent",
      role: "数据分析工作台",
      period: "2026.10 起 · 活跃开发",
      description:
        "从一个业务问题出发，找到可用的数据表，核对指标口径，再生成和执行 SQL。结果可以继续追问，也可以导出为 CSV。",
      href: "https://github.com/yaoziyaoguai/data_agent",
      tags: [{ tag: "Rust" }, { tag: "TypeScript" }, { tag: "SQL" }],
      highlights: [
        { text: "检索时按当前用户的表权限筛选，执行查询和下载结果时再次核对。" },
        { text: "把团队确认的指标定义与个人纠错记录分开保存，更新元数据时保留人工修订。" },
      ],
    },
    {
      id: "default-video-factory",
      title: "帧间 Frame",
      slug: "video-factory",
      role: "视频创作与剪辑",
      period: "2026.08 起 · 活跃开发",
      description:
        "从选题和脚本开始，把生成镜头、实拍素材与动画排版放进同一条时间线。审片时可以只返修其中一个镜头。",
      href: "https://github.com/yaoziyaoguai/video-factory",
      tags: [{ tag: "TypeScript" }, { tag: "React" }, { tag: "FFmpeg" }],
      highlights: [
        { text: "逐镜确认素材和费用，定稿后可导出成片、字幕和多轨剪辑工程。" },
        { text: "保留 FCPXML、OTIO 等剪辑格式，方便把工程交给后期继续调整。" },
      ],
    },
    {
      id: "default-zhibi",
      title: "执笔 Zhibi",
      slug: "zhibi",
      role: "长篇小说创作工作台",
      period: "2026.12 起 · 活跃开发",
      description:
        "在电脑上写长篇连载时，随手查阅这一章之前的人物关系和故事设定，沿着引用回到原文。",
      href: null,
      tags: [{ tag: "Electron" }, { tag: "TypeScript" }, { tag: "SQLite" }],
      highlights: [
        { text: "按章节和人物视角核对已知信息，避免角色提前知道后文情节。" },
        { text: "写作建议由作者决定是否采纳。桌面版正在开发中。" },
      ],
    },
    {
      id: "default-smart-stock-helper",
      title: "观市",
      slug: "smart-stock-helper",
      role: "行情分析与模拟交易",
      period: "2026.11 起 · 活跃开发",
      description:
        "把看盘、筛选、收盘复盘和模拟交易串起来。选中一只股票，就能对照不同周期的走势，回看当时判断的依据。",
      href: "https://github.com/yaoziyaoguai/smart_stock_helper",
      tags: [{ tag: "Python" }, { tag: "PostgreSQL" }, { tag: "JavaScript" }],
      highlights: [
        { text: "把评分拆成趋势、量价、动量和基本面四部分，逐项查看依据。" },
        { text: "模拟账户单独记录委托、成交与持仓，方便复盘交易过程。" },
      ],
    },
    {
      id: "default-portfolio",
      title: "个人网站",
      slug: "personal-site",
      role: "内容平台与站点运维",
      period: "2026.03 起 · 持续维护",
      description:
        "把技术笔记、长文合集和交互图解放在同一个站点。文章从草稿到发布、改稿和撤回，都在后台管理。",
      href: "https://github.com/yaoziyaoguai/first_myself_site",
      tags: [{ tag: "Next.js" }, { tag: "Payload CMS" }, { tag: "PostgreSQL" }],
      highlights: [
        { text: "内容变更后同步刷新公开页面和检索索引，登录用户按实际权限读取。" },
        { text: "在 GitHub Actions 里用真实数据库和浏览器验证归档、互动与 RSS，再部署到阿里云。" },
      ],
    },
    {
      id: "default-agent-tool-harness",
      title: "Agent Tool Harness",
      slug: "agent-tool-harness",
      role: "工具调用离线评测",
      period: "2026.04–05 · 阶段性实践",
      description:
        "从执行记录里核对 Agent 是否选对了工具、最终有没有完成任务。修改工具定义后，可用同一批样本比较结果。",
      href: "https://github.com/yaoziyaoguai/agent-tool-harness",
      tags: [{ tag: "Python" }, { tag: "Trace" }, { tag: "Evaluation" }],
      highlights: [
        { text: "从单次调用追到整条任务，标出重复尝试、参数错误和无效返回。" },
        { text: "把多次执行汇总成回归报告，定位哪些工具组合值得调整。" },
      ],
    },
    {
      id: "default-mindforge",
      title: "MindForge",
      slug: "mindforge",
      role: "个人知识库实验",
      period: "2026.05–06 · 阶段性归档",
      description:
        "把零散资料整理成可以回查原文的知识卡片。先让模型起草，逐条审核后，再把卡片收进知识库。",
      href: "https://github.com/yaoziyaoguai/mindforge",
      tags: [{ tag: "Python" }, { tag: "TypeScript" }, { tag: "BM25" }],
      highlights: [
        { text: "按关键词检索已批准的卡片，也能从主题视图串起相关资料。" },
        { text: "项目已经暂停，仓库保留了产品取舍和开发复盘。" },
      ],
    },
    {
      id: "default-token-talk",
      title: "Token Talk",
      slug: "token-talk",
      role: "播客制作工作台",
      period: "2026.08 · 阶段性实践",
      description:
        "把一期播客的选题、资料查证、脚本修改和配音准备放在同一个工作区，按栏目管理每期节目的制作进度。",
      href: "https://github.com/yaoziyaoguai/token_talk_you",
      tags: [{ tag: "TypeScript" }, { tag: "Codex" }, { tag: "Playwright" }],
      highlights: [
        { text: "研究和脚本分步审阅，保留修改版本，方便回到需要返工的环节。" },
        { text: "检查脚本后再进入语音合成，付费配音需要人工确认。" },
      ],
    },
    {
      id: "default-vehicle-memory-benchmark",
      title: "Vehicle Memory Benchmark",
      slug: "vehicle-memory-benchmark",
      role: "车载助手记忆评测",
      period: "2026.05–06 · 阶段性实践",
      description:
        "用一组连续对话检查车载助手的长期记忆。用户更改偏好或要求忘记某件事后，再追问一次，观察助手能否给出合适的回答。",
      href: "https://github.com/yaoziyaoguai/vehicle_memory_benchmark",
      tags: [{ tag: "Python" }, { tag: "Memory" }, { tag: "Evaluation" }],
      highlights: [
        { text: "分别检查抽取、保存、更新、删除、召回和最终回答，定位信息在哪一步丢失。" },
        { text: "用统一的预测文件重放评测，把目标系统的运行与离线判分分开。" },
      ],
    },
    {
      id: "default-dev-co",
      title: "dev_co",
      slug: "dev-co",
      role: "编程助手协作工具",
      period: "2026.09–11 · 阶段性实践",
      description:
        "让不同编程助手接手同一个项目时，能查到正在做什么、哪些决定仍然有效，以及上一次验证到了哪里。",
      href: "https://github.com/yaoziyaoguai/dev_co",
      tags: [{ tag: "Python" }, { tag: "Codex" }, { tag: "Claude Code" }],
      highlights: [
        { text: "需求变化时区分已经确定的修改与暂存的想法，保留一份当前项目记录。" },
        { text: "用脚本核对仓库结构和测试记录，减少重复交接。" },
      ],
    },
    {
      id: "default-my-first-agent",
      title: "My First Agent",
      slug: "my-first-agent",
      role: "本机 Agent 原型",
      period: "2026.04 起 · 阶段性实践",
      description:
        "在 macOS 上试做一个能读项目、改文件、运行测试的个人助手。当前仍是实验原型，主要用来研究多步任务中的授权和恢复。",
      href: "https://github.com/yaoziyaoguai/my-first-agent",
      tags: [{ tag: "Python" }, { tag: "CLI" }, { tag: "macOS" }],
      highlights: [
        { text: "修改文件前确认操作范围，执行后用差异和测试结果核对改动。" },
        { text: "尝试在任务暂停后保留上下文，让用户补充要求再继续执行。" },
      ],
    },
    {
      id: "default-gpt-oracle-web",
      title: "GPT Oracle Web",
      slug: "gpt-oracle-web",
      role: "浏览器自动化",
      period: "2026.09–10 · 阶段性实践",
      description:
        "让编程助手借助已登录的 Chrome，把方案或代码交给 ChatGPT 网页端复核，再把审阅意见带回本地开发环境。",
      href: "https://github.com/yaoziyaoguai/gpt_oracle_web",
      tags: [{ tag: "Shell" }, { tag: "CDP" }, { tag: "JavaScript" }],
      highlights: [
        { text: "读取页面上的模型标识和已提交消息，确认问题发到了正确的会话。" },
        { text: "结合回答正文和生成状态判断何时可以取回结果。" },
      ],
    },
    {
      id: "default-claude-hud",
      title: "Claude HUD",
      slug: "claude-hud",
      role: "终端监控工具",
      period: "2026.03 · 阶段性实践",
      description:
        "在另一个终端窗口查看 Claude Code 正在调用什么工具、启动了哪些子任务，以及消耗了多少 Token。",
      href: "https://github.com/yaoziyaoguai/my_claude_code_hud",
      tags: [{ tag: "Python" }, { tag: "Textual" }, { tag: "JSONL" }],
      highlights: [
        { text: "通过钩子记录执行事件，按时间顺序显示在终端侧栏。" },
        { text: "把工具调用、子任务和用量汇总放在一起，便于跟踪长任务。" },
      ],
    },
    {
      id: "default-ai-flow-prompts",
      title: "AI Flow Prompts",
      slug: "ai-flow-prompts",
      role: "开发提示词模板库",
      period: "2026.05 · 阶段性实践",
      description:
        "把需求澄清、实施、审查和交接时常用的指令整理成可以直接复用的模板。",
      href: "https://github.com/yaoziyaoguai/ai_flow_prompts",
      tags: [{ tag: "Markdown" }, { tag: "Codex" }, { tag: "Claude Code" }],
      highlights: [
        { text: "按任务类型提供入口，说明每个模板需要哪些上下文。" },
        { text: "保留项目接入示例，把使用说明和可复制的指令分开。" },
      ],
    },
    {
      id: "default-blog-studio",
      title: "Blog Studio",
      slug: "blog-studio",
      role: "技术博客写作工具",
      period: "2026.10 · 阶段性实践",
      description:
        "从笔记、代码、实验记录或半篇草稿出发，按读者的背景组织一篇技术文章，也可以只改指定段落。",
      href: "https://github.com/yaoziyaoguai/blog-studio",
      tags: [{ tag: "Markdown" }, { tag: "Research" }, { tag: "Writing" }],
      highlights: [
        { text: "把已经验证的结果、尚未验证的判断和后续实验分开写。" },
        { text: "保留 Markdown 母稿，正文定稿后可以单独规划图示和排版。" },
      ],
    },
    {
      id: "default-ste100-explain",
      title: "ste100_explain",
      slug: "ste100-explain",
      role: "技术讲解工具",
      period: "2026.10 · 阶段性实践",
      description:
        "借鉴简化技术英语的写作原则，用具体例子和图解说明复杂机制，让读者能自己推演条件变化后的结果。",
      href: "https://github.com/yaoziyaoguai/ste100_explain",
      tags: [{ tag: "ASD-STE100" }, { tag: "Markdown" }, { tag: "HTML" }],
      highlights: [
        { text: "按内容选择静态图、交互演示或分步讲解。" },
        { text: "用参数变化和反例检查解释是否成立，保留读者可以复核的依据。" },
      ],
    },
  ] satisfies ProjectSummary[],
  contact: {
    introText: "如果你也在学习数据、AI 评测或 Agent 工程，欢迎通过邮箱或 GitHub 联系我。",
    methods: [
      {
        title: "GitHub",
        value: "@yaoziyaoguai",
        description: "查看公开项目、文章相关代码与学习记录。",
        href: "https://github.com/yaoziyaoguai",
      },
    ] satisfies ContactMethod[],
    topics: [
      { label: "数据工程与数据质量" },
      { label: "AI 评测与回归测试" },
      { label: "Agent 工程实践" },
    ] satisfies Direction[],
  },
  blog: {
    description: "记录数据工程、AI 评测、Agent 与 Harness 工程的学习和实践。",
    emptyMessage: "文章还在整理中，可以稍后再来看看。",
  },
} as const;
