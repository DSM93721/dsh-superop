# dsh-superop 0.2.9 — 交付说明（从多智能体 D3 研究回流的工程改进）

日期：2026-12-24。状态：**代码与文档已完成；CLI fresh Host 进程与重启后的桌面 GUI 新会话均已实测 `agent:pack` 与 SOP Loop depth-2（见“实测证据”“验证状态”）。**

## 这次改了什么

来自「控制论驱动的多智能体协同」D3 研究中的真实工程失败（预算超支、钱/时间口径混乱、子代理越界读、深度不够编排不动）：

1. **`agent:cost`（新确定性 op，read-only）** —— 把反复手写的会话树成本/墙钟脚本收进 `sop`：按 `parent` 会话返回直接子会话与子树 committed usage（tokens 分项）、`createdAt→last event` 墙钟、steps/toolCalls、endReason、depth。需 `SOP_ALLOW_SESSIONS=1`（或显式 `root` 目录）。
2. **预算判定** —— `agent:cost` 接受 `budgetTokens` / `budgetMs` / `includeParent`，返回 `budget.verdict`（`WITHIN_BUDGET` / `OVER_BUDGET`）、ratio、overBy；这是 **check** 不是硬停。
3. **可选委派预算闸** —— `lib/index.js` 通过 `ctx.tools.guard`：仅当 `SOP_BUDGET_TOKENS` / `SOP_BUDGET_MS` 或 config.budgetGuard 设置时启用；`subagent` / `workflow` 派发前用 `agent:cost` 检查，已超限则**拒绝新的派活**（重试无法绕过）。测量不可用时 fail-open；只挡已超支后的新派活，无法预知下一次开销。
4. **`agent:pack`（新确定性 op）** —— 按 `## <id>` 把 markdown 题面切成角色专属 prompt（前言+自己的 ids），返回每角色 chars/sha256、`duplicateIds`、`unassigned`；未知 id 报错。用于给无工具 workflow 角色 inline 注入，不再靠共享目录 + “只读自己题”的口头约束。
5. **SOP Loop 预设纪律** —— `cordis.patch.yml` 加“委派实验纪律”：冻结题面/键 → fresh 单代理筛查 → 预算 → `agent:pack` 切片 → 同窗同预算；另把 SOP Loop `tool-subagent` 的 `maxDepth` 设为 **2**，允许 depth-1 协调者派生 roles（D3 团队臂曾报 `subagent depth 2 exceeds maxDepth 1`）。**首发时这一行只加在了 `preset-falsify`，SOP Loop 漏加；fresh-host 实测暴露后已补到 `preset-soploop` 的 `tool-subagent` 行，并在 `test/preset-check.mjs` 加了 `soploop/subagent-maxdepth-2` 断言。仅 `subagent`（spawn）提升；`subagent_fork` 仍按 Host 默认 1。**
6. README 中英表、HELP、CHANGELOG、selftest 同步。

## 实测证据

- `node bin/sop.mjs --selftest`（`SOP_ALLOW_SESSIONS=1`，本条 CLI 于本地 Node；清掉环境里的 `DSH_SESSION_ID`）：**166 total / 152 pass / 0 fail / 14 net-skipped**。注：若保留 `DSH_SESSION_ID` 且该会话当前没有子代理，`agent-cost-budget` 一例会假失败（它断言 children 预算超限；服务默认 `includeParent=false`），属环境依赖。
- `agent:cost{parent:<root>, recent:80}` 重算 D3 结果：ARC 团队 14 个子会话合计 **31,733,645**、单代理 **16,398,844**，与独立复核数字逐位一致。
- `agent:pack` 切 H7 ARC 12 题 EXAM：6 角色各 2 题；A 14106 / B 12085 / C 7404 / D 4803 / E 8926 / F 10044 字符；抽查 A 不含 T03、B 不含 T01。
- `test/guard-check.mjs`：模拟/实测 session 下，小预算时 `subagent` 被拒（`sop budget gate: subagent denied — tokens .../1, childrenSpanMs .../1`），`sop` 不受影响。
- **fresh Host 进程（CLI）实测，2026-12-24 晚**：证据在 `_scratch/`（工作区根），CLI 为安装版 0.3.0-rc.5；profile `verify029` = `headless` + `@dsm93721/dsh-superop`（workspace link，改后文件）。凭证用 overlay 重新启用桌面账户服务（`authorization`/`deepseek-account`/`credentials`），否则 headless 报 `MISSING_CREDENTIAL`。
- **`agent:pack`**：`sop{op:"agent:pack", args:{file:_scratch/pack-fixture.md, roles:{A:["T01"],B:["T02"]}}}` → `ok:true`；A chars=54 sha256=772dea59…，B chars=53 sha256=0a61fd5f…。会话 `session-0e54c88e-8dd6-4c46-84b3-5d594cc3dbd7`；`_scratch/v029-pack.jsonl`。
- **`maxDepth` 对照**：修复前 fresh Host 里 depth-1 子代理回 `subagent depth 2 exceeds maxDepth 1`（`_scratch/v029-depth-before.jsonl`，session `95afbfb2`）；修复后 d1（SOP Loop 预设）派 d2 成功，d2 回复 `DEPTH2_OK`，其系统上下文为 `Delegation depth for subagent: current 2, maximum 2`（`_scratch/v029-depth-after3.jsonl`；会话 `session-c59ae7c1` → `4458790c`(depth1) → `95ee1126`(depth2)）。因 headless root 不按预设组装，该次用 overlay 把全局 `tool-subagent.agentPreset` 指向 `soploop` 并补 `cordis-host-runner` 服务（SOP Loop 预设含 `tool-cordis`）；这是测试装置，不是生产路径。
- `test/preset-check.mjs`（Electron-as-Node）：**49/49 pass**，含新增 `soploop/subagent-maxdepth-2 | maxDepth=2`；`creator-shape-parity` 把 `maxDepth` 视为有意差异。`--dump-config` 里 `preset-soploop` 的 `tool-subagent.config.maxDepth: 2`（`_scratch/verify029-dump2.txt` L744）。
- **重启后的桌面 GUI 实测，2026-12-24 21:49–21:50**：Host PID 15084 于 21:47:59 启动，当前新会话 root=`session-df875be1…`（`agentPreset=standard`, depth 0）→ d1=`bc61e29b…`（`agentPreset=soploop`, depth 1）→ d2=`f5c67461…`（`agentPreset=soploop`, depth 2）。证据快照 `_scratch/gui029-evidence.json`（含 3 个 transcript 的捕获时 sha256、行号及关键行 `lineSha256`）：root L72 `agent:pack` `ok:true`（A=54/`772dea59…`，B=53/`0a61fd5f…`）；d1 L21–22 记录 d2 且 spawn `isError:false`；d2 L13 上下文写明 ``Delegation depth for `subagent`: current 2, maximum 2, remaining levels 0…``，L19 回复 `DEPTH2_OK`。同一上下文里 `subagent_fork` 仍是 `maximum 1`。root L66 还记录相对路径 `_scratch/pack-fixture.md` 的 ENOENT（Host cwd 为 desktop profile 目录）；改传工作区绝对路径即成功。

## 验证状态

- **桌面 GUI 已在重启后的新会话实测通过**：`agent:pack` 返回 ok=true；d1/d2 transcript header 确认 `agentPreset=soploop`、delegationDepth 1/2，d2 上下文 `current 2, maximum 2` 且回复 `DEPTH2_OK`。本次 GUI root 自身是 `standard`；不能把这一结果表述为“root 以 SOP Loop 运行”。证据为 `_scratch/gui029-evidence.json` 的原 transcript 解压直读，不是旧摘要或旧缓存。
- CLI（`node bin/sop.mjs`）与 fresh CLI Host（上面）已用新代码跑通；预设 YAML 已在 `--dump-config` 与 preset-check 校验；桌面 Host 的预设运行时现已由上述 GUI depth-2 链路实测。
- `agent:cost` 只扫描最近 `recent`（默认 80）个会话文件；只统计 queried subtree 的子会话，不含外层 Lead/root，除非显式 `includeParent`。
- 验证用 overlay/patch 在 `_scratch/`（不属于 bundle），不随包发布。

## 启用方式

- 测量：设 `SOP_ALLOW_SESSIONS=1`（模型能看到 `agent:cost` 输出中的会话数字）；`agent:cost` 本身通过 `sop` 调用。
- 预算闸：设 `SOP_BUDGET_TOKENS` / `SOP_BUDGET_MS` 环境变量，或在 profile 的 `tool-superop` 行加 `config.budgetGuard: {tokens, ms, recent, includeParent}`。默认不设 = 闸不注册。
- 预设/深度：改 [cordis.patch.yml](../cordis.patch.yml)；**重启应用**后新会话生效（重启后的 GUI 新会话已实测）。SOP Loop 的 spawn `subagent` 为 `maxDepth: 2`。
- 使用 `agent:pack`：`sop` 调用 `{ "op": "agent:pack", "args": { "file": "<md>", "roles": { "A": ["T01","T02"], ... } } }`，把返回的 `roles.<name>.prompt` inline 给无工具角色；记录 sha256。

## 边界

- 这些改动只减少误测/返工与越界风险；它们**不**证明多智能体比单代理更值得（D3 研究本身是 exploratory/复核 ISSUES）。
- 硬闸不能阻止第一次超支；`agent:pack` 仍需调用方使用，未自动串进 workflow 模板。
- 桌面 GUI 中 `agent:pack` 的 `file` 相对路径按 Host 进程 cwd 解析（本次是 `C:\Users\benin\.dsh\profiles\desktop`，不是会话工作区）；实测相对路径 ENOENT，应传工作区绝对路径或相对 Host cwd 的有效路径。
- depth-2 结论只覆盖 spawn `subagent`；d2 的上下文仍显示 `subagent_fork` 为 `current 2, maximum 1`，不能外推到 fork。
