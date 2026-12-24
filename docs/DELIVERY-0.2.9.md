# dsh-superop 0.2.9 — 交付说明（从多智能体 D3 研究回流的工程改进）

日期：2026-12-24。状态：**代码与文档已完成，已跑离线/CLI 自测；本轮当前 Host 仍缓存旧模块，未在重启后的 GUI 新会话里实测（见“验证状态”）。**

## 这次改了什么

来自「控制论驱动的多智能体协同」D3 研究中的真实工程失败（预算超支、钱/时间口径混乱、子代理越界读、深度不够编排不动）：

1. **`agent:cost`（新确定性 op，read-only）** —— 把反复手写的会话树成本/墙钟脚本收进 `sop`：按 `parent` 会话返回直接子会话与子树 committed usage（tokens 分项）、`createdAt→last event` 墙钟、steps/toolCalls、endReason、depth。需 `SOP_ALLOW_SESSIONS=1`（或显式 `root` 目录）。
2. **预算判定** —— `agent:cost` 接受 `budgetTokens` / `budgetMs` / `includeParent`，返回 `budget.verdict`（`WITHIN_BUDGET` / `OVER_BUDGET`）、ratio、overBy；这是 **check** 不是硬停。
3. **可选委派预算闸** —— `lib/index.js` 通过 `ctx.tools.guard`：仅当 `SOP_BUDGET_TOKENS` / `SOP_BUDGET_MS` 或 config.budgetGuard 设置时启用；`subagent` / `workflow` 派发前用 `agent:cost` 检查，已超限则**拒绝新的派活**（重试无法绕过）。测量不可用时 fail-open；只挡已超支后的新派活，无法预知下一次开销。
4. **`agent:pack`（新确定性 op）** —— 按 `## <id>` 把 markdown 题面切成角色专属 prompt（前言+自己的 ids），返回每角色 chars/sha256、`duplicateIds`、`unassigned`；未知 id 报错。用于给无工具 workflow 角色 inline 注入，不再靠共享目录 + “只读自己题”的口头约束。
5. **SOP Loop 预设纪律** —— `cordis.patch.yml` 加“委派实验纪律”：冻结题面/键 → fresh 单代理筛查 → 预算 → `agent:pack` 切片 → 同窗同预算；另把 SOP Loop `tool-subagent` 的 `maxDepth` 设为 **2**，允许 depth-1 协调者派生 roles（D3 团队臂曾报 `subagent depth 2 exceeds maxDepth 1`）。
6. README 中英表、HELP、CHANGELOG、selftest 同步。

## 实测证据

- `node bin/sop.mjs --selftest`（`SOP_ALLOW_SESSIONS=1`，本条 CLI 于本地 Node）：**166 total / 152 pass / 0 fail / 14 net-skipped**。
- `agent:cost{parent:<root>, recent:80}` 重算 D3 结果：ARC 团队 14 个子会话合计 **31,733,645**、单代理 **16,398,844**，与独立复核数字逐位一致。
- `agent:pack` 切 H7 ARC 12 题 EXAM：6 角色各 2 题；A 14106 / B 12085 / C 7404 / D 4803 / E 8926 / F 10044 字符；抽查 A 不含 T03、B 不含 T01。
- `test/guard-check.mjs`：模拟/实测 session 下，小预算时 `subagent` 被拒（`sop budget gate: subagent denied — tokens .../1, childrenSpanMs .../1`），`sop` 不受影响。

## 验证状态（未独立复核的部分）

- 当前 GUI 会话的 Host 进程在改动前已加载旧 `engine` 与旧预设：fresh 子代理 `verify-superop-029` 仍报 `sop: 无效或已裁 op: agent:pack` 与 `subagent depth 2 exceeds maxDepth 1`。**因此这些改动要在重启应用 / 新 Host 进程的新会话里才生效，本次未做重启后 GUI 实测。**
- CLI（`node bin/sop.mjs`）已用新代码跑通；预设 YAML 未在 DSH 宿主里解析验证（bundled python 无 yaml；preset-check 需 Electron Node）。
- `agent:cost` 只扫描最近 `recent`（默认 80）个会话文件；只统计 queried subtree 的子会话，不含外层 Lead/root，除非显式 `includeParent`。

## 启用方式

- 测量：设 `SOP_ALLOW_SESSIONS=1`（模型能看到 `agent:cost` 输出中的会话数字）；`agent:cost` 本身通过 `sop` 调用。
- 预算闸：设 `SOP_BUDGET_TOKENS` / `SOP_BUDGET_MS` 环境变量，或在 profile 的 `tool-superop` 行加 `config.budgetGuard: {tokens, ms, recent, includeParent}`。默认不设 = 闸不注册。
- 预设/深度：改 [cordis.patch.yml](../cordis.patch.yml)；新会话生效（本轮未重启验证）。
- 使用 `agent:pack`：`sop` 调用 `{ "op": "agent:pack", "args": { "file": "<md>", "roles": { "A": ["T01","T02"], ... } } }`，把返回的 `roles.<name>.prompt` inline 给无工具角色；记录 sha256。

## 边界

- 这些改动只减少误测/返工与越界风险；它们**不**证明多智能体比单代理更值得（D3 研究本身是 exploratory/复核 ISSUES）。
- 硬闸不能阻止第一次超支；`agent:pack` 仍需调用方使用，未自动串进 workflow 模板。
