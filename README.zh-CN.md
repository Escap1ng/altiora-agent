<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/hero-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/hero-light.svg">
    <img src="docs/brand/hero-light.svg" width="100%" alt="Altiora —— 向更高处">
  </picture>
</div>

<h1 align="center">Altiora</h1>

<p align="center"><em>ad altiora</em> —— 向更高处。</p>

<p align="center">让完整的 agent 在你的机器上干实事：写代码、跑命令、查资料、建 3D 模型，提供命令行工具与 Windows 桌面应用。</p>

<p align="center">
  <a href="https://www.npmjs.com/package/altiora-agent"><img src="https://img.shields.io/npm/v/altiora-agent?style=flat-square&labelColor=111216&color=16a36a" alt="npm 版本"></a>
  <a href="https://github.com/Escap1ng/altiora-agent/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Escap1ng/altiora-agent/ci.yml?style=flat-square&label=CI&labelColor=111216" alt="CI 状态"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-16a36a?style=flat-square&labelColor=111216" alt="许可"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22.18-16a36a?style=flat-square&labelColor=111216" alt="Node 版本"></a>
  <a href="desktop/"><img src="https://img.shields.io/badge/platform-Windows%20%2B%20CLI-16a36a?style=flat-square&labelColor=111216" alt="平台"></a>
</p>

<p align="center">
  <a href="README.md">English</a> | 简体中文
</p>

<p align="center">
  <a href="#设计">设计</a> ·
  <a href="#状态">状态</a> ·
  <a href="#用法">用法</a> ·
  <a href="#桌面应用">桌面应用</a> ·
  <a href="#开发">开发</a> ·
  <a href="#路线图">路线图</a>
</p>

---

Altiora 让完整的 agent 在真实工作目录中干实事：写代码、跑命令、查证一手资料、构建 3D 模型；每个工具调用都经过强制权限判定，并记录进只追加的会话日志，可随时恢复、分叉、回退或回放。

## 设计

### 架构

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/architecture-zh-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/architecture-zh-light.svg">
    <img src="docs/brand/architecture-zh-light.svg" width="100%" alt="Altiora 架构：CLI 与桌面端驱动 runAgent 循环，循环使用 providers、tools 与 permissions，并写入只追加的 JSONL 会话日志">
  </picture>
</div>

`runAgent` 接收 provider、工具注册表、权限引擎与日志写入端。它边运行边追加每一轮、每次尝试、每个工具调用、每次权限判定与结果，并发出 `RunEvent` 对象。CLI 渲染器与桌面窗口消费这些事件；核心层不向 stdout 写入任何内容。模型上下文由日志投影而来，因此恢复、分叉与回放读取的是同一份文件。

导入关系强制了边界：`src/core` 不导入 `src/providers` 或 `src/cli`，协议格式只留在 provider 适配器内，桌面壳导入构建后的核心并在 Electron 主进程里运行同一个循环。窗口与循环之间没有 HTTP 监听。

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/log-zh-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/log-zh-light.svg">
    <img src="docs/brand/log-zh-light.svg" width="100%" alt="只追加的 JSONL 会话日志是唯一事实源；模型上下文由它投影而来，恢复、分叉与回放读取同一份文件">
  </picture>
</div>

日志是唯一事实源。模型上下文每一轮都由它重建，恢复、分叉与回放只是同一份文件的三种视图。

### 原则

- **会话日志是唯一事实源。** 模型上下文由它投影而来，恢复、分叉、回放与崩溃恢复都基于同一份数据。被中断的工具调用在恢复时结算，而不是被静默丢弃。
- **权限由框架强制，而不是在提示词里请求。** 规则按 `deny -> ask -> allow` 首次匹配生效。无头运行有显式的 `unattended` 策略，其中 `ask` 变为 `deny`。
- **provider 差异只留在边缘。** 核心层使用语义化消息；OpenAI 兼容协议格式、`reasoning_content` 往返与工具调用分片组装都集中在一个适配器里。
- **依赖面尽量小。** 只有当运行时依赖能抵得上自身成本时才引入；测试用 `node:test`；CLI 用 `node:util` 解析参数。
- **Windows 是一等平台。** 命令以参数数组启动，绝不使用 `shell: true`；路径归属用 `path.relative` 比较解析后的路径。

## 状态

当前发布：**0.4.2** 已在 GitHub 上（npm 为 0.4.0）。0.4.2 是 bug 修复版本：重新居中桌面图标几何，避免字形裁切；将行菜单、置顶圆点、折叠箭头、加号与关闭按钮等文字符号图标换成共享 SVG 图标；并移除会话行的独立置顶圆点（置顶/取消置顶仍在行菜单中）。M13 仍在进行（剩余：用量视图、密度设置、快捷键文档、重命名/置顶/删除与工作区切换的桌面单测）。

已交付：

- CLI 至 M7：带工具活动的流式聊天、权限规则、支持恢复与分叉的 JSONL 会话、AGENTS.md 上下文、压缩、子 agent、网页抓取、`apply_patch`、`/stats` `/compress` `/model`，以及上下文窗口探测。
- 桌面端至 M8：Electron 壳，含会话侧栏、工作区选择、文件树与只读预览、流式思考过程与审批对话框；可执行文件与安装包都带应用图标。
- 定时计划：零依赖 cron 解析器、JSON 存储与无头执行器，通过 `altiora schedule` 与桌面侧栏的定时计划管理器暴露。
- MCP（M9）：零依赖 stdio 客户端，发现外部工具并以 `mcp_<server>_<tool>` 暴露，走同一套权限规则，服务故障相互隔离。
- 诊断与技能（M10a）：`altiora doctor` 检查 node、配置、API key、provider 可达性与存储，支持文本或 JSON 输出；Markdown 技能从用户配置目录与 `.altiora/skills` 加载，把名称与描述列入系统提示，正文通过只读的 `skill` 工具按需读取。
- harness 规格、hooks 与指纹（M10b）：会话记录工具集与配置指纹，每轮记录输入指纹；受信配置中声明的 hooks 在允许的工具调用前后执行，带超时，结果写入会话日志。
- 检查点（M11，0.4.0）：变更类工具执行前，把它声明的文件复制进会话目录；`sessions rewind` 与 `/rewind` 还原文件并把日志截断到该调用之前。shell 副作用不在此列。
- 模型接入与选择（M12，0.4.0）：原生 Anthropic Messages、Gemini GenerateContent 适配器与 OpenAI 兼容适配器并存，主流 OpenAI 兼容厂商以预设形式提供（`deepseek`、`qwen`、`kimi`、`zhipu`、`minimax`、`mimo`、`xai`、`opencode`、`opencode-go`、`openrouter`），`altiora models [--live] [--presets]` 列出 profile 并查询端点，`/model` 在轮次之间切换已配置 profile 或裸模型名，桌面输入舱的模型标签可免重启切换。
- 桌面补齐（M13，进行中）：会话重命名、置顶、带确认的删除与标题搜索；工作区切换；只读的技能与 MCP 连接面板，数据由运行中的运行时经 `altiora:catalog` 提供（服务器命令、工具数与启动错误）。
- 桌面界面改版：默认简体中文、英文收在设置中，双语首页且输入舱在首次发送后下沉，常驻进度面板（计划、工作文件、技能），带文件夹开合动画的工作区列表，从日志派生的会话标题，以及运行时权限模式切换。
- npm 包名为 `altiora-agent`，命令名为 `altiora`。

验证：`npm test` 运行单元测试与针对模拟 OpenAI 兼容服务的端到端测试，`npm run lint`、`npm run typecheck` 与 `npm run build` 作为门禁。桌面包有独立的 agent 服务测试，NSIS 安装包已在 Windows 上完成静默安装与卸载验证。CI 在 ubuntu、macOS 与 Windows 上跨 Node 22 与 24 运行两个包，包含桌面构建、类型检查与测试。

已知限制：

- 安装包未签名，首次运行会触发 SmartScreen 提示。
- 检查点只还原变更类工具在工作区内声明的文件；`bash` 的 shell 副作用与 hooks 造成的改动不会撤销。每个会话最多保留 50 个检查点，超出按最旧优先清理，存放在会话目录下。
- `altiora-agent@0.4.2` 已在 GitHub 打 tag，但尚未发布到 npm；npm 上最新仍是 0.4.0。
- MCP 客户端仅覆盖工具能力：resources、prompts、sampling 与 HTTP/SSE 传输不在范围内。
- 原生适配器覆盖 OpenAI 兼容、Anthropic Messages 与 Gemini GenerateContent；Vertex AI、Bedrock 等云厂商专属鉴权未实现。Gemini 适配器只处理文本与工具，不暴露思考预算或媒体生成。
- 桌面应用目前面向 Windows，没有浏览器界面。
- 桌面界面已本地化（中文与英文）；按约定 CLI 输出保持英文。
- 定时任务无人值守运行，因此没有匹配 `--allow` 规则的写入会被直接拒绝，而不是排队等待批准。

## 环境要求

Node.js 22.18 或更新版本。开发时由 Node 的类型剥离直接运行 TypeScript，试用 CLI 无需构建步骤。

## 用法

```sh
export ALTIORA_API_KEY=...
altiora run "summarize this repository" --model deepseek-flash --base-url https://api.deepseek.com/v1
```

写文件与执行命令需要显式规则：

```sh
altiora run "fix the failing test" --model deepseek-flash \
  --allow read --allow glob --allow grep \
  --allow "edit(src/**)" --allow "bash(node --test *)"
```

规则使用 `tool(pattern)` 语法，按 deny、ask、allow 的顺序判定。只读工具默认允许；`--permission-mode unattended` 把所有未匹配的 `ask` 变为 `deny`，`--permission-mode auto` 放行安全操作、对高风险命令、MCP 调用与越界路径仍然询问，`--permission-mode full` 放行所有未被 deny 规则拦截的 `ask`，`--permission-mode plan` 阻止一切写入。路径会被解析，越出工作区即拒绝。

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/permissions-zh-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/permissions-zh-light.svg">
    <img src="docs/brand/permissions-zh-light.svg" width="100%" alt="权限判定流程：工具调用按 deny、ask、allow 的顺序判定，先匹配先生效；无人值守模式把 ask 变为 deny">
  </picture>
</div>

`task` 以全新上下文运行子 agent，其工具集不含 `task` 本身，因此子 agent 不能嵌套。`webfetch` 只接受公网 http(s) URL：回环、私有、链路本地与元数据地址一律拒绝，重定向会重新校验，响应上限 5 MB。

`altiora init` 为新项目写入 `.altiora/config.json` 与 `AGENTS.md` 骨架。

`altiora doctor` 是启动失败时的第一站：检查 node 版本、配置有效性与项目配置信任状态、API key 是否存在、provider `/models` 可达性、工作区可写性与会话目录，任一检查出错即以非零码退出。脚本使用可加 `--output-format json`。

交互式会话运行 `altiora chat --model deepseek-flash`。它跨轮保持同一会话、流式输出回答、打印工具活动，并在规则判定为 `ask` 时询问 y/N；`/new` 开启新会话，`/stats` 打印 token 与工具计数，`/compress` 按需压缩会话，`/model` 切换模型并重新探测限制，`/exit` 退出。一轮进行中按 Ctrl+C 只中止该轮，不结束会话。

`contextWindow` 默认为 `"auto"`：启动时向 provider 的 `/models` 列表询问该模型的窗口与输出上限一次，列表无答案时回退到 128k，若配置或 `--context-window` 已给出数值则完全跳过该请求。压缩在解析后窗口的 85% 处触发。

`apply_patch` 把 Codex 风格的 `*** Begin Patch` 更新作为一次编辑跨多个文件应用：每个新增、更新、移动与删除都先在内存中校验，任一 hunk 失败则所有文件保持原样。`edit` 仍是单次唯一替换的工具。

配置优先级为：CLI 参数 > `ALTIORA_*` 环境变量 > `.altiora/config.json` 中的项目配置（仅在受信任时）> `altiora config path` 打印的用户配置。

### 模型接入与选择

`provider` 默认为 `openai`，走 OpenAI 兼容的 `chat/completions` 协议；设为 `"anthropic"` 时改用原生 Messages API（`https://api.anthropic.com`），设为 `"gemini"` 时改用原生 GenerateContent API（`https://generativelanguage.googleapis.com/v1beta`，`x-goog-api-key`，工具调用会原样回传 `thoughtSignature`）。OpenAI 兼容厂商提供预设，自动填入 endpoint 与 key 变量：`deepseek`、`qwen`、`kimi`、`zhipu`、`minimax`、`mimo`、`xai`、`opencode`、`opencode-go` 与 `openrouter`。profile 设置这些 provider 时继承对应预设，除非显式写了 `baseUrl` 或 `apiKeyEnv`；顶层 `provider` 同理。`altiora models --presets` 打印完整表格。

厂商当前模型 ID（2026 年 12 月）：OpenAI `gpt-6.2-astra`、`gpt-6.2-sol`、`gpt-6-astra`；Anthropic `claude-fable-5-2`、`claude-opus-5-5`、`claude-sonnet-5-5`、`claude-haiku-5-5`（1M 上下文、128K 输出）；Gemini 4 `gemini-4-neon`、`gemini-4-argon`、`gemini-4-carbon`、`gemini-4-hydrogen`；DeepSeek `deepseek-flash`、`deepseek-v4-pro`（1M 上下文、最高 384K 输出）；Qwen `qwen4-max`、`qwen4-35b-a3b`；Kimi `kimi-k3.1-pro`；智谱 `glm-5.4`；MiniMax `MiniMax-M4`。模型 ID 轮换很快，桌面模型卡会为每个预设列出几个候选，`--live` 会读取各 endpoint 的实时列表。

```json
{
  "provider": "gemini",
  "model": "gemini-4-neon",
  "models": {
    "ds": { "provider": "deepseek", "model": "deepseek-v4-pro" },
    "zen": { "provider": "opencode", "model": "gpt-6.2-astra" }
  },
  "routing": { "compaction": "ds" }
}
```

`models.<name>` 声明可复用 profile，携带自己的 `provider`、`model`、`baseUrl`、`apiKeyEnv`、`contextWindow`、`temperature` 与 `maxOutputTokens`；`routing` 可把压缩、默认子智能体、explore、planner、executor 指向某个 profile。`altiora models [--live] [--json]` 列出当前模型与全部 profile，`--live` 还会查询各 endpoint。`/model <profile|model>` 在两轮之间切换：命中配置 profile 时一并切换 provider、endpoint 与 key，未命中则按当前 endpoint 的临时模型名处理。桌面模型胶囊提供同样的 profile 列表，运行中拒绝切换。

桌面新增模型适配卡：未配置模型时启动即弹出，模型胶囊菜单末尾也固定提供「模型管理」。选择厂商预设后，可直接点选候选模型名或手动填写，再输入 API key 保存；应用会把 `provider`、`model`、`apiKeyEnv` 写入配置文件（保留时间戳备份），用系统凭据能力加密保存 key（`credentials.json`，经 Electron `safeStorage`），并直接重载运行时，无需重启。环境变量仍优先于已保存的 key。

会话是用户数据目录下的只追加 JSONL 文件。每一轮、每次尝试、每个工具调用、每次权限判定与工具结果都会被记录；模型上下文由该日志投影，因此被中断的工具调用会在恢复时结算。

```sh
altiora sessions list
altiora sessions show <id>
altiora run "keep going" --resume <id>
altiora run "try another approach" --fork <id>
```

每个变更类工具执行前，harness 会把该工具声明的文件复制进会话目录，每个会话最多 50 个检查点，超出按最旧优先清理。回退会还原这些文件、删除该调用新建的文件，并把日志截断到该调用之前，恢复后的会话看到的是还原后的状态：

```sh
altiora sessions rewind <id>
altiora sessions rewind <id> --to 3
```

只覆盖工作区内被声明的文件；`bash` 的 shell 副作用与 hooks 的改动不会撤销。聊天中的 `/rewind [seq]` 执行同样的还原并刷新内存中的历史。

面向脚本时，`--output-format json` 打印单个结果对象，`--output-format stream-json` 打印 NDJSON 事件（`system`、`assistant`、`user`、`result`），并带稳定的 `session_id`。

定时任务存放在用户数据目录的 `schedules.json`，以无人值守策略无头运行（仅执行允许清单内的写入）：

```sh
altiora schedule add nightly "0 3 * * *" "summarize the repo" --allow "write(docs/**)"
altiora schedule list
altiora schedule run-now <id>
altiora schedule watch
```

桌面应用在后台运行同一个调度器，并在侧栏提供定时计划管理器。

### MCP 服务

外部工具来自 stdio 上的 MCP 服务，由零依赖 JSON-RPC 客户端对话。在用户配置或 `.altiora/config.json` 中配置：

```json
{
  "mcpServers": {
    "everything": {
      "command": "node",
      "args": ["D:/mcp/everything-server.js"]
    }
  }
}
```

每个服务的可选字段：`env`（附加环境变量）、`cwd`（工作目录，相对路径按工作区解析）、`timeoutMs`（每请求硬超时，默认 30000）、`enabled`（设为 `false` 跳过该服务）。每个服务是一个子进程，用参数数组启动，绝不经过 shell。

工具以 `mcp_<server>_<tool>` 暴露，与内置工具走同一套权限规则：无匹配规则的调用在 `default` 与 `auto` 模式下询问，在 `plan` 与 `unattended` 下直接拒绝，在 `full` 下放行；服务声明的 `readOnlyHint` 会把工具标记为只读。项目级服务仅在项目配置受信任时加载（`--trust-project` 或 `permissions.trustProjectConfig`），因为启动服务就是执行代码。

启动失败、崩溃或超时的服务会被隔离：在 stderr 报告不可用，运行不带它的工具继续。运行结束或中止时所有服务都会被终止，不留孤儿进程。

### 技能

技能是 Markdown 文件，放在用户配置的 `skills` 目录与工作区的 `.altiora/skills/` 下。同名时项目技能覆盖用户技能。可选 frontmatter 给出名称与描述；没有时以文件名为名称、首个非标题行为描述：

```markdown
---
name: review
description: Review a diff and list concrete risks
---
Read the diff, then report findings in severity order.
```

只有名称与描述进入系统提示，完整正文通过只读的 `skill` 工具按需加载，长指令在被需要之前不占上下文。`@path` 行导入其他文件，包含关系与深度规则同 `AGENTS.md`，每个技能正文上限 20k 字符。

### Hooks

Hooks 在允许的工具调用前后运行。在用户配置或受信任的 `.altiora/config.json` 中声明；项目配置默认不受信任，因为 hooks 会执行命令：

```json
{
  "hooks": [
    {
      "event": "pre_tool_use",
      "matcher": "write",
      "command": ["node", "scripts/check-write.mjs"],
      "timeoutMs": 5000
    }
  ]
}
```

`event` 为 `pre_tool_use` 或 `post_tool_use`；`matcher` 把 hook 限定到某个工具（`*` 或省略表示全部）。命令以参数数组启动、绝不经过 shell，工作目录为工作区，环境变量含 `ALTIORA_HOOK_EVENT`、`ALTIORA_TOOL`、`ALTIORA_CALL_ID` 与 `ALTIORA_WORKSPACE`。每种结果（成功、非零退出、超时、中止）都会以 `hook` 记录写入会话日志。Hooks 不能改变权限判定，被拒绝的调用不触发 hook，hook 失败也不会阻塞工具。

## 桌面应用

`desktop/` 是同一核心之上的 Electron 壳。agent 循环运行在主进程，通过 IPC 向渲染层流式推送 `RunEvent`；审批经模态框往返，preload 桥只暴露窗口实际使用的通道。没有 HTTP 监听。

窗口打开在双语首页：居中的欢迎语与下方输入舱，首轮开始后输入舱下沉到底部。每一轮渲染为时间线，带实时计时、可折叠的思考过程、每个工具调用一行，回答以 Markdown 呈现。

- **工作模式**：Altiora 字标下方的三段按钮在 通用（写代码、跑命令、改文件）、科研（查证一手资料）与 三维（自动生成并迭代 3D 模型，专属提示词套件规划中）之间切换。选择本地持久化，只改变每轮运行的系统提示。
- **侧栏**：新任务与自动化入口、收纳技能/连接/设置/关于的应用菜单，以及分组行在闭合与展开文件夹之间动画切换的工作区列表。技能与连接打开只读面板，列出发现的 markdown 技能与已声明的 MCP 服务器（含工具数与启动错误）。会话标题取自日志中的首条用户消息；搜索可过滤，排序控件在最近与名称之间切换。
- **进度面板**：常驻列，含计划、工作文件与技能三张卡片。结果文件仅在写入成功后收集，历史回放会重建计划、文件列表与已用工具标签。
- **输入舱**：权限标签打开菜单，在 `default / plan / auto / full`（每次询问 / 计划只读 / 自动审批 / 完全访问）之间切换；模型标签显示当前模型及其上下文窗口。
- **设置**：语言（中文或英文）与主题（浅色或深色），均在本地持久化。

调度器随应用启动、退出时停止，因此窗口打开期间定时任务会照常触发。

| 场景 | 命令 |
|---|---|
| 运行源码 CLI | `node src/cli/main.ts run "..."` |
| 运行构建后 CLI | `altiora run "..."` |
| 启动桌面应用 | `cd desktop && npm install && npm run start` |
| 构建安装包 | `cd desktop && npm run package` |

`npm run package` 会重新构建核心、把其 `dist` 拷入应用，并在 `desktop/release/` 生成 NSIS 安装包与免安装版本。安装包按用户安装、允许选择目录，且未签名，首次运行会触发 Windows SmartScreen 提示。安装器美术资源来自 `desktop/scripts/make-icons.py`，需要 Pillow，会重新生成 `desktop/build/` 下的 ICO、头图与侧图。标识是炭黑圆角方块配白色双峰图形，同一图形也出现在侧栏与首页。

### 界面截图

以下为中文界面；英文界面截图见 [English README](README.md#screenshots)。

![首页：居中欢迎语与输入舱](docs/screenshots/zh/home.png)

首页：欢迎语居中，输入舱在其下方，带权限与模型标签；侧栏可切换工作区。

![完成的一轮：时间线、回答与常驻进度面板](docs/screenshots/zh/app.png)

完成的一轮：带思考过程与本地化工具行的时间线、Markdown 回答，以及展示环境、Git 变更、计划与产出文件的进度面板。

![写入工具调用前的审批对话框](docs/screenshots/zh/approval.png)

写文件的工具调用会等待显式批准，对话框列出确切路径与判定原因。

![从快速打开选择器打开的只读预览](docs/screenshots/zh/preview.png)

快速打开选择器以只读预览方式打开文件。

截图可用 `cd desktop && npm run shots` 从当前界面重新生成（中英各一套）。

## 项目指令与上下文

`AGENTS.md` 从仓库根目录逐级加载到工作目录，另加配置目录中的全局文件。仅含 `@path` 的行会导入另一个文件，最多四层且只允许在仓库内部；合并后的文本上限为 48k 字符。

每一步之前，框架会估算请求大小、用 provider 报告的输入 token 校准估算值；一旦上下文超过可用窗口的 85%，就把较早部分按固定模板摘要、逐字保留最近的尾部，并把这次压缩记入会话日志。摘要在回放中保留，因此 `sessions show` 与恢复看到的上下文与模型当时看到的一致。

## 开发

```sh
npm install
node src/cli/main.ts --help
node src/cli/main.ts config path
npm test
npm run typecheck
npm run build
cd desktop && npm run typecheck && npm test
```

## 目录结构

| 路径 | 内容 |
|---|---|
| `src/cli` | 命令入口与输出渲染器 |
| `src/core` | agent 循环、上下文组装、压缩、运行事件 |
| `src/config` | schema、路径解析、profile、AGENTS.md 发现 |
| `src/providers` | 模型适配器（OpenAI 兼容、Anthropic、Gemini）与厂商预设 |
| `src/tools` | 工具定义与执行 |
| `src/permissions` | 权限规则与工作区归属 |
| `src/session` | 只追加 JSONL 日志、投影、恢复、检查点 |
| `src/schedule` | cron 解析、计划存储、无头调度器 |
| `src/mcp` | 零依赖 MCP stdio 客户端与工具管理 |
| `src/skills` | Markdown 技能加载器 |
| `src/hooks` | 工具调用前后 hook 执行器 |
| `src/runtime` | 运行时组装与共享会话执行器 |
| `src/util` | glob 与并发池辅助 |
| `desktop/src` | Electron 主进程、agent 服务与 IPC 处理 |
| `desktop/renderer` | 窗口结构、样式、渲染模块与语言包 |
| `desktop/scripts` | 核心拷贝、图标生成、UI 冒烟与截图脚本 |
| `test` | 单元、端到端测试与 mock 服务夹具 |
| `scripts` | 构建辅助脚本（`fix-dts.mjs`） |
| `docs/brand` | README 首图素材 |
| `docs/screenshots` | README 截图，按界面语言分目录 |

## 路线图

详细计划、验收标准与推迟项见 [docs/PLAN.md](docs/PLAN.md)。

| 里程碑 | 目标版本 | 范围 |
|---|---|---|
| M12 | CLI 0.4.0（已交付） | 原生 Anthropic 与 Gemini 适配器、能力矩阵、`altiora models`、会话中切换模型、桌面模型适配卡 |
| M13 | desktop 0.4.0（进行中） | 会话重命名/置顶/删除、工作区历史、只读的技能与连接面板；用量视图与密度/快捷键仍待完成 |

顺序是刻意的：MCP 带来最大的外部工具池，M10 把 harness 自身变成可比对的版本化数据，M11 为文件写入补上安全网。指针式压缩推迟到基于摘要的压缩出现实测上下文丢失之后再做。

已交付：M9 MCP、M10a/M10b 的诊断、技能、hooks 与 harness 指纹、M11 检查点、MA-MD 优化、M12 模型接入与选择（含预设与模型适配卡）、M13 会话管理与只读目录面板、侧栏会话搜索与排序，以及定时计划模块。

### 明确的非目标

- 浏览器界面或本地 HTTP 服务；桌面应用通过 Electron IPC 与循环通信。
- 插件图架构；MCP、技能与 hooks 计划以更少的机制覆盖同样的需求。
- 操作系统沙箱、LSP 服务、agent 团队与计算机操作。
- 在 OpenAI 兼容适配器够用之前，不做原生 Anthropic 与 Gemini 协议格式。

## 许可

Apache-2.0

发布流程见 [RELEASING.md](RELEASING.md)。
