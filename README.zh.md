# dsh-superop（`sop`）— DeepSeek Harness 的确定性外置工具面与证伪循环预设（中文说明）

一个 DSH **bundle**，声明六个 Host 插件行与一个 agent 预设：工具 `sop`（约 29 个操作：高精度算术、命题逻辑判定、引用抗幻觉核对、
外置记忆、真实代码执行、中英 token 成本、带隐私守门的网络抓取、账本写入、自身工具调用遥测），默认启用的
**outcome typing** 行（把 `sop`、`pwsh`/`bash`/`shell`、`web_fetch` 的 payload 失败标成 `ToolOutcomeError`），
实验性 **REL-0** 工具（`rel_bind`、`rel_verify`、`rel_status`、`rel_submit`、`rel_metrics`）做 soft 自缚闸门与确定性数字自我镜像，
以及默认关闭的 `tool-control`、`tool-blackboard`、`tool-algedonic`；保留 agent 预设 `soploop`（SOP Loop）；0.2.4 起它挂载内置**创造（Creator）模式**工具面。
全部在**你自己的机器**上、用**你自己的模型**运行：无托管服务、无账号、无遥测上报。

> 英文概览见 [README.md](./README.md)。

## 为什么要它

模型恰恰在计算机最可靠的地方不可靠：长位算术、推理反例、"这句话我到底在文件里读到过没有"、
"这段代码会打印什么"。`sop` 把这些判断从模型里搬出去，交给本机确定性代码，并返回**可审计**的结果
（数值、退出码、报错原文、文件:行号、哈希），而不是一段自信的散文。

27 题实测（同一模型 `qwen4-max`）：

| 维度 | 裸模型（无工具） | 本机 + 插件 |
|---|---|---|
| 精确数值 | 57%（平均 1411 输出 token、12.7 s） | **100%**（平均 2 ms） |
| 本机文件取证 | 0%（结构上不可能） | **100%** |
| 机器/会话遥测 | 25% | **100%** |
| 命题逻辑 | 100% | 100%（额外给反例赋值与审计痕迹） |
| 代码行为 | 简单题也能 100%（靠记忆） | 100%（真跑出来，不是背出来的） |

## 前置条件

- [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh) ≥ 0.3，且 profile 挂载了默认工具根（`@deepseek-ai/dsh-base` 自带）。
- Node.js ≥ 20。
- profile 里已配好任一兼容 chat-completions 的模型（任意 provider）。
- 可选：`python3` + `tiktoken` → `lang:*` 用真实 token 数；缺省退回已标定估计器（留出 MAE ≈ 19%）。

## 安装

```bash
# A. 走 git（需要到 github.com:443 的 git-over-HTTPS 通道可用）
dsh plugin --profile desktop add github:DSM93721/dsh-superop

# B. 没有 git 通道？（本机实测：git 连 github.com:443 连接失败，但 api / raw / codeload 均可达）
#    下载压缩包后从目录安装：
curl -L -o sop.tgz https://codeload.github.com/DSM93721/dsh-superop/tar.gz/refs/heads/main
tar -xzf sop.tgz            # 解出 dsh-superop-main/
dsh plugin --profile desktop add /绝对路径/dsh-superop-main

# C. 不再需要单独安装：agent 预设 `preset-soploop`（SOP Loop）就在本 bundle 的
#    cordis.patch.yml 里，装完在会话的模式选择器里直接选。
```

Windows：用 `Invoke-WebRequest -Uri … -OutFile sop.tgz` 下载、`tar -xzf sop.tgz` 解压（Win10+ 自带 tar）；
传给 `dsh plugin add` 的路径必须是**绝对路径**。实测本机 `git ls-remote https://github.com/DSM93721/dsh-superop.git`
返回 `Failed to connect to github.com:443`，所以路径 B 是本环境的可靠安装法。

手工等价：在 profile 的 `package.json` 里加

```jsonc
"dependencies": { "@dsm93721/dsh-superop": "link:C:/绝对路径/dsh-superop-main" },
"dsh": { "profile": { "bundles": ["@dsm93721/dsh-superop"] } }
```

## 验证

```bash
dsh --profile desktop --dump-config | grep -E 'superop|soploop'
# 应出现：tool-superop、tool-rel-0、tool-control、tool-blackboard、tool-algedonic、tool-outcome-typing、preset-soploop
node bin/sop.mjs --selftest                           # 期望 {"total":154,"pass":137,"fail":0,"skippedNet":17}
node test/contract.mjs                                # 期望 18/18 PASS
node test/schema-check.mjs                            # 期望 violations=0
node test/outcome-typing.test.mjs                     # 合并后的分类器与监听器接线
# 预设组合体检：要能读 app.asar 的运行时，普通 node 读不了
#   bash:       ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" test/preset-check.mjs
#   powershell: $env:ELECTRON_RUN_AS_NODE=1; Start-Process -FilePath "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe" `
#               -ArgumentList '"<绝对路径>\test\preset-check.mjs"' -NoNewWindow -Wait -RedirectStandardOutput out.txt -RedirectStandardError err.txt
# 期望 summary pass=47/47
node test/session-check.cjs <会话 id> --silence       # 审计一条真实会话干了什么（见下）
QIANWEN_API_KEY=… SOP_BASE_URL=… node test/effort-battery.mjs   # 思考档位电池
```

重启应用（或在 Plugins 面板中操作，启用 HMR 时可直接热加载）。之后模型侧看到 `sop` 与实验性 REL-0 工具。
REL 行在未使用 REL 工具或承诺前保持惰性，现有 `sop` 调用不受它的闸门影响。

## 可调用清单

| op | 作用 | 需联网 | 写本地 |
|---|---|---|---|
| `math:eval\|stats\|unit\|int\|hash\|date\|permtest\|stability` | 60 位定点算术、统计、单位、大整数、哈希、日期、配对符号置换检验、显式欧拉稳定性边界 | 否 | 否 |
| `logic:check\|table` | 真值表蕴含判定＋反例赋值、前提矛盾、冗余前提、逐步审计；`steps[].from` 认 0 基下标、`given[i]`、前提原文（连接词写法无关）或前一步的 `to` | 否 | 否 |
| `cite:check` | 声明 vs 来源对账：关键词覆盖、数字必现、最高级数值比对 | 否 | 否 |
| `mem:op` | put/get/search/list + `slice`（带行号与哈希的文件切片） | 否 | 是（`~/.dsh/sop/mem.json`） |
| `code:check` | 真机语法检查＋风险规则＋输入输出用例回归 | 否 | 临时文件 |
| `code:xlate\|parity` | js↔python 子集互译；parity＝双语同跑同输入比输出 | 否 | 临时文件 |
| `priv:scan\|preflight` | 检出密钥/PII/本机路径；出站预检（放行或否决，头被剥） | 否 | 否 |
| `web:search\|fetch\|grab\|read\|cache` | Bing 检索、抓取、同源扒取（查 robots）、带锚点阅读 | **是** | 缓存 `~/.dsh/sop/cache` |
| `lang:cost\|check\|fix\|pair\|calib` | 中英 token 成本、混排风格体检、无损规范化、同义对保真 | 否 | 仅当你传 `target` |
| `sum:round\|lesson\|write` | 账本体检、候选规律抽取去重、按节幂等写入并自检 | 否 | 仅你指定的文件 |
| `silence:gate\|calib\|dots\|policy` | 把问题路由到 DIRECT/THINK/REFUSE/CORRECT，并按电池标定 | 否 | 否 |
| `doubt:triage` | 第二轮反馈分诊 → `HOLD`/`AUDIT`/`RESTATE`/`ADOPT-CHECK`，附实测回复 token 预算与账本出处；**不输出概率**（H16 实测自报置信 AUC 53.8＝噪声） | 否 | 否 |
| `agent:tools\|subagents\|waste\|cost\|pack` | 实测自己的工具使用：次数、失败率、p50/p95 延迟、浪费 KB；`agent:cost` 给出会话树 token/墙钟与可选预算判定；`agent:pack` 把 `## <id>` 分节题面切成角色专属 prompt | 否 | **读会话日志，默认关闭** |
| `sop:selftest` | 跑整套自测（共 154 项，137 项离线跑；其余由环境变量门控） | 否 | 否 |

批量：`{"jobs":[{"op":...,"args":{...}}, ...]}` —— 一次调用多操作，逐项返回 `ok`/`err`，只读操作并发执行。

### Outcome typing：payload 失败的信封分类（0.8.0+，默认启用）

根作用域的 `tool-outcome-typing` 行（`lib/outcome-typing/index.js`）取代原来独立的
`@local/dsh-outcome-typing` bundle。它读取工具的结构化 payload，而不是正则显示文本：
`web_fetch` HTTP ≥400（429 单独为 `rate-limit`）、前台 `pwsh`/`bash`/`shell` 非零退出或超时、`sop` 任意 `ok:false` 条目。
分类后保留原模型可见内容不变，但包成 `ToolOutcomeError`：`message.isError=true`、`error.code="OUTCOME_<KIND>"`、
`outcome_kind`/`outcome_kinds`/`reason`（适用时加 `status_code` 或 `exit_code`）。它不重试、不等待、不改内容；
下游行为是否改善需另测。详见 [docs/OUTCOME-TYPING.md](docs/OUTCOME-TYPING.md)。

### 实验性 REL-0：自缚闸门与数字自我镜像（0.3.0+）

本 bundle 新增第二个 Host 插件行 `tool-rel-0`（`lib/rel/index.js`），提供五个工具：`rel_bind` 选定任务特异的
确定性检查（目前 `file_exists`、`file_contains`）与受闸门约束的工具；`rel_verify` 记录证据并返回 typed failure；
`rel_status` 读取 sidecar 账本；`rel_submit` 只接受已验证且当前仍成立的承诺；`rel_metrics` 返回数字快照：
token 输入/输出/缓存/推理（仅当 provider 报告）、墙钟/步骤/工具时延、Unicode 字符数、工作量、工具/工作流计数、
回答表层逻辑信号、REL 事件计数，以及可观测的沉默代理指标（首字延迟、推理流字符、静默步骤、`sop silence:gate` 路由分布）。
隐藏激活或私有思维链明确列为未测，不冒充估计。`turn-stopping` 监听器可在文本已发布后 steer 追加一步，但不能撤回已发文字。
0.3.1 新增 opt-in `REL_REQUIRE_METRICS=1` 收尾闸门（本会话没调用过 `rel_metrics` 时 steer 一次），让数字镜像不只是“可用”，还会在收尾前被要求读取。
0.3.2 新增 `metric_min` 承诺（例如提交前要求 `metricsCalls >= 1`）及 `REL_FIXED_COMMITMENTS` / `REL_FIXED_ONLY=1`，用于把外部固定检查表 F 与行动者自选检查器 S 对齐比较。
0.3.3 用唯一临时文件名与 Windows 暂时性重试加固账本写入；不是跨进程事务，也不合并多写者账本。

**soft 边界：**这是实验性研究原型。账本默认是 OS 临时目录下的 sidecar；若模型有完整文件系统/profile 权限，它可以改插件、账本或环境变量。
它不是 OS 沙箱。用于可审计实验时，请安装到隔离 CLI profile 并设置 `REL_STATE_DIR` / `REL_METRICS_DIR`，详见 [docs/REL-0.md](docs/REL-0.md)。
本工作区的 DSH 后端没有最终自由文本提交前钩子，因此不要宣称能拦截直接输出的最终答案；在外层不可写 profile/OS 边界补齐前，REL 只能叫 **soft 自我约束**。

**研究状态（2026-12-25）：**机制测试通过，但任务效能未被确认；外层不可写 profile/OS 边界（G3）仍缺。小样本 BudgetReply pilot 中 prompt-only 1/3、仅反馈 2/3、固定外部闸门 3/3、自选绑定预留 3/3——固定外部强制在这一窄任务上有帮助，但 S 未优于 F。storageDomain 探针还发现默认 `single` layout 在跨进程并发写时会丢更新，因此插件仍使用 JSON sidecar 账本。不要把这些 pilot 写成强自控或 REL 任务效能证据。研究侧另有一个 C04b 树预算监控完成加固（M1–M3 单测 18/18；一次预注册两子 E2E 以 cap40000 通过 trigger→inject→ack→final 并落 sidecar）。从 0.4.0 起，该 monitor 作为**默认关闭**的 `tool-control` 行提供；状态为单写者，不是多进程事务。详见 [docs/RESEARCH-STATUS.md](docs/RESEARCH-STATUS.md) 与 [docs/CONTROL.md](docs/CONTROL.md)；结果：https://github.com/DSM93721/rel-self-governance/blob/main/c04b-tree/C04B-TREE-HARDENING-RESULTS.md 。

### 实验性控制行：树预算监控（0.4.0+，默认关闭）

实验性 `tool-control` 行（`lib/control/index.js`）是显式启用的进程内控制面：默认 `enabled: false` 不注册任何工具或监听器；设为 `true` 并给出正数 `cap` 后，它把加固的 C04b 树预算监控挂在 Host 中——按 root 及其子代理树聚合 committed usage，严格 `treeCumulative > cap` 在 root 下一 pre-step 写一条 `BUDGET_BREACH` JSONL alarm 并注入该 step；sidecar 保存越限、已发与待注入状态，支持单写者本地重启恢复。可选 `settledOnly: true`（0.6.0+，默认 false）会在仍有贡献子未 `turn/end` 时先 defer，待这些子结算后再 emit，使 measured 可对齐两子最终 usage；它是会计快照选项，不是及时熔断。实验性 `alarm_emit`/`alarm_ack` 只在启用时可用。它不是跨进程事务，也不是 OS/安全边界，且不证明 H4 或 REL 任务效能。详见 [docs/CONTROL.md](docs/CONTROL.md)。

### 实验性黑板行：claim/notes/complete（0.5.0+，默认关闭）

实验性 `tool-blackboard` 行（`lib/blackboard/index.js`）默认惰性；只有 `config.enabled: true`（并给 `dir`，可选 `tasks` 初始化新板）才注册 `claim_task`、`board_list`、`board_note_read`、`board_note_write`（CAS）和仅 owner 可用的 `complete_task`。它是本地共享文件协调原型，不是租约/安全/质量承诺；C06b 显示简单任务自然语言团队也能 clean，只有无消息下界才分出黑板差异。详见 [docs/BLACKBOARD.md](docs/BLACKBOARD.md)。

### 实验性 algedonic 咨询行：异常优先监控（0.7.0+，默认关闭）

`tool-algedonic` 行（`lib/algedonic/index.js`）是**只咨询、不自动执行**的运行时异常通道，默认关闭。显式启用后，它观察可信会话事件，按确定性规则识别重复工具调用、致命工具错误连击（`already-claimed` 等已知业务拒绝不算 fatal）与单步 token 突增，把异常排队给最近的 live 父代理或 root，并在该代理下一 pre-step 至多注入 `k` 条紧凑 `ALGEDONIC DIGEST`；暴露 `algedonic_ack`，写 JSONL 审计日志与本地单写者 pending/seen/acked sidecar。它不会自动停止、重启或改派任务。详见 [docs/ALGEDONIC.md](docs/ALGEDONIC.md) 中的配置、事件语义、Phase 0 回放发现与单 root Phase 1 smoke 边界。

### 只读审阅 skill：`c03a-review`

`skills/c03a-review/SKILL.md` 由 SOP Loop 的 `skill-filesystem` 挂载，是给**人工或独立 rater** 的只读清单（S/D/G/R/M/O_obs/T；1/0/UNKNOWN+证据）。它不自动评分、不作为闸门；κ=1.00 只在 15 份校准样本（含 10 份构造稿）成立，不外推任意真实论文。可直接阅读或在 SOP Loop 用 `skill` 加载；不要把它变成自评工具。

## Agent 预设

本 bundle 只声明一个普通 `@deepseek-ai/dsh-agent-preset` 行：`preset-soploop`（SOP Loop）。

| 行 id | 预设 id | 显示名 | 挂载内容 |
|---|---|---|---|
| `preset-soploop` | `soploop` | SOP Loop | 同一循环，把 `sop` 当默认判官，加沉默门（DIRECT / THINK / REFUSE / CORRECT），**并等同内置创造模式的全套工具面**：`plugin_manager`、`cordis_inspect`、skill（含 `dsh-doc`）、`present`、`todo_write`、`exit_plan_mode`、`subagent`/`subagent_fork`/`workflow`、`schedule`、compaction（8192/4096/1024） |

`soploop` 与内置 **Creator（创造）** 预设 `cordis` 逐行对齐：行 id、`group`/`isolate`/`disabled` 形状、
config 键集合都一致（`test/preset-check.mjs` 每次都比对），所以这个模式里的循环可以直接装插件、
改 DSH 自己，而不只是读。0.9.0 起按用户要求移除了原来的纯提示词 `falsify` 预设；SOP Loop 是本 bundle
唯一保留的 agent 预设。

**难题工作法（0.10.0+，写入 SOP Loop persona）：** 遇到困难问题或研究停滞，先**自由联想**——不评判地列出多种方向、类比、反例、红旗与意外路径，保持发散；再收敛为一句可验证判据的**大目标**（范围、不做什么、怎样算失败）；把大目标拆成**小目标/任务树**，标注每项成本（token/算力/墙钟/依赖）与反馈速度；从**成本最低、反馈最快、最能杀死错误假设**的一项开始做，不先堆最贵实验。**“先做”不等于串行做完一个子项目**：同时推进2–3条便宜、可证伪的子项目/假设，按成本×反馈速度×信息量重排预算；卡住可暂存切臂，跨项目的正负结果互相启发，每条仍有判据/预算/停止线。每做完一项，把结果与可复用规律写回 `LAB.md` 的 `## 循环`/`## 经验`（失败与反例同样写），成熟交付时再把验证过的方法回写流程、插件代码和测试。发散不是结论，大目标不是口号。

**证据充分性纪律（0.11.0+，写入 SOP Loop persona）：** **组件修复通过≠总体目标或效果门槛通过**；模型拟合、模型选择率、API返回成功等局部PASS只支持对应子命题，必须分开报告效果、预算、失败项与未测边界，不得升格为系统成功。声称新种子/新域前，用机器审计覆盖源码候选域常量的宽索引超集，不靠手写名单；发现复用要披露并保留旧证据。成本先确认口径：实测`rel_metrics`可能只计根父会话，父子成本要从子会话日志另计并注明并发/不可归因，父增量或累计不是净省。每个评分阈值要有刚好越界/未越界反例测试（如“至少2条数字锚”必须拒绝只有1条的报告）；重大结论仍由fresh验证者重读原源、复算并找反例。

**对外表达（0.12.0+，写入 SOP Loop persona）：** 内部思考保持审慎、反例意识和不确定性意识；给用户看的正文先直接说“是什么、得到了什么、现在能做什么”，用肯定句陈述已证实事实，避免把“尚未/不证明/不能”堆成免责声明或反复冲淡主结论。只有技术或事实必要且会影响安全、决策、可信度，或用户明确要求风险清单时，才用否定/限制句；边界在结论后用一句集中说明。确定就说确定，不确定就明确说“不确定”并给关键理由，不用空泛保守代替答案。

**最终交接（0.13.0+，写入 SOP Loop persona）：** 在受控合成父子交接实验（P48/P49）中，同证据下的防御式措辞把父级推向 ASK_CHILD/ESCALATE；告诉父级“你已获授权、你是最终决定人”也没有恢复首轮采纳。给上级或子级 Agent 的最后一条消息要由发送方完成承诺：一句明确建议或判断、证据边界与下一步、谁负责。内部 CoT 保留反例与备择，但不要让“不能保证/不能确认/请你决定”吞掉结论或把责任推回父级。证据确实不足时也要肯定式承诺：“现在不能决定，缺 X，需由 Y 补取。”这也是一条明确承诺。

**网络检索分流（0.14.0+，写入 SOP Loop persona）：** SOP `web:*` 的 Bing 结果常偏国内，只作国内可达来源、缓存、合规抓取、隐私预检和兜底，不要把它当成国际文献的唯一搜索入口。国际论文、官方文档/API 先用运行时内置 `web_search`（DeepSeek 自带）发现线索，再对来源核对。GitHub 可先试国内可达路线或缓存/CDN 镜像；连不到或不完整就立刻切到内置搜索/抓取，不要反复打同一个失败域名。记录 URL，分清来源原文与自己的推断。

**外部先行研究纪律（0.15.0+，写入 SOP Loop persona）：** 超过 5 分钟的新实验，先写清已有最强基线、预期超越谁、结果会改变哪个决定；没有就不开。优先用现有基准和代码：查清 TSB-AD/TSB-UAD/TimeEval 是否可用、是否含计数型数据、参考基线能否本地跑，先复现 1–2 个强基线，再决定是否自研。子智能体按来源/角色分化（论文/仓库/issue、数据、独立复现、对抗审查），不要让同模型同工具的 Agent 重复表态。把算力花在公开基准扫描、真实数据和基线复现上，不投在私有小样本的 20 分钟注册循环。检测器只是零件，最终要回到可执行任务、动作、成本和净收益：便宜常驻监控→休眠→LLM 唤醒→隔离调查，必须与 always-on/人工基线比较。

循环：`目标 → 假设 → 证伪判据 → 限时实验 → 判定 → 修正假设 → 记录`，直到目标判据被数据满足。
账本是工作区 `LAB.md`：`## 目标` 一句可验证判据、`## 循环` 每轮一行
（`| n | H | 判据 | 预算 | 结果 | 证据 | 下一步 |`）、`## 经验` 一行一条可复用规律。每轮先写文件再推进，
跨轮状态以文件为准，不信记忆。

输出纪律由 persona 固定：思考只留判据与结论，正文 ≤3 行加工具调用，不重述工具输出、不贴长日志、
不写计划稿与过程总结；shell 调用必带 `timeoutMs`（60–120 s）。超时＝本轮未判定：收部分输出、缩小范围或
换假设，不重复同类等待；彼此独立的假设同回合并行发出，不轮询。连续 3 轮 INCONCLUSIVE → 换观测手段而非换措辞。

**0.2.8 起的长上下文结论复核**：若结论依赖长上下文、压缩摘要、旧读取缓存或大段工具输出（经验触发：
>32KB 文本、≥5 个来源，或引用的是二手摘要），在写账本/交付前先写 ≤15 行验证包（待核结论、来源路径或 URL
加行号/sha、判据/反例），再用**全新 `subagent`**（不是 `subagent_fork`）重读原源、复算关键数字并找反例。
没有证据、未复核或预算不足时只能标「未独立复核」，不能写「已验证」；短小单事实读取不反射式分身，每轮最多一个
验证分身。这是预设的提示词纪律，不是引擎强制的硬拦截；验证者也不能只读主代理的摘要。

调参位置：**Plugins → SOP Loop → compose**，或改 `cordis.patch.yml` 重装。预算那句、账本路径与
表头都在 persona 里；要加回某个工具就补一行，例如 `- id: tool-todo` / `name: '@deepseek-ai/dsh-tool-todo'`。
注意 Web 组合编辑器保存的会按行 id 整段替换 `config.plugins`。
必填键别漏：`tool-fs-search.sampleOverCapGlobResults`、`tool-todo.allowParallelInProgress`、
`plan-mode.section` 都没有回退值，而预设子行只在**会话选用该模式时**才校验——所以 `node test/preset-check.mjs`
（需能读 app.asar 的运行时，见「验证」）把这套检查提前到离线跑，顺带核对工具面是否仍与内置 `cordis` 一致。

边界：预设是提示词级的行为约束，不强制执行任何东西；唯一硬约束是每次调用的 `timeoutMs`（超时的命令交给后台
job 而非杀掉）。目标续跑受 goal 自身轮次上限约束，证伪判据仍由模型自己给，会话 resume/fork 后目标保持解除
状态直到人类要求继续。工具面本身的正确性请用 `sop:selftest` 验证。

另一条边界：预设给的是**工具面**，不是**权限模式**。沙箱模式与审批策略（`workspace-write` /
`danger-full-access`）是会话级旋钮，按 profile 配（Settings 里的新会话默认权限），Agent 创建时
「选哪个 agent 预设」与「选哪个权限预设」是两条独立的轴。SOP Loop 会话现在能调 `plugin_manager`，
但它要不要先弹批准，仍取决于该会话的权限模式。

## 思考档位与沉默：测过，不是宣称

预设让模型少说话。那它真的**不想了**吗？没有：四条 agent 会话共 219 个 assistant 步，
**没有思考块的步数 = 0**，哪怕可见正文只剩 3 个字符。提示词纪律管的是「出不出示」；只有模型路由层面
才能真的不产出思考，而真正做到时（`reasoning_effort: off`）思考是 **0 字符**、输出 42 token。

代价是什么？14 题 × 4 组实测（真值全部由引擎现算）：

| 组 | 正确率 | 平均输出 token |
| --- | --- | --- |
| off，不给工具 | 57% | 4 |
| high 思考，不给工具 | 93% | 241 |
| **off + `sop` 工具** | **93%** | **91** |
| high 思考 + `sop` 工具 | 93% | 231 |

把算式交给工具，思考买到的东西全都能拿到，而输出只有对方的 **38%**——前提是工具**在输入非法时报错而不是
替你猜**（见 [CHANGELOG.md](./CHANGELOG.md) 里 `math:date` 那条）。例外是**用自然语言表述的逻辑题**：
把句子符号化本身就是要想的部分，硬灌 `logic:check` 会让模型把轮次烧光、干脆不答（离线实测 6 次里 4 次没答案）。
完整写法、诚实边界与复现命令：[docs/EFFORT.zh.md](./docs/EFFORT.zh.md)（另有英文版）。

`silence:gate` 自己就能路由对：在 18 题上与实测「该不该关思考」**18/18 一致**
（`DIRECT`/`REFUSE`/`CORRECT` → 可关，`THINK` → 别关）。

## 审计你自己的会话

`test/session-check.cjs` 解开一条本地会话日志，打印它**实际**跑在哪个预设下、交给模型的工具清单、
每次 `sop` 调用及其返回原文、未收尾的后台 job，以及**沉默体检**（逐步的思考字符 vs 正文字符，
外加三个旗标：零思考步、省略号伪装、思考里只是复述工具已给出的数字）。只读你本机数据，不写任何东西：

```bash
node test/session-check.cjs 68aa… --silence          # 可传会话 id、会话目录或日志路径
node test/session-check.cjs <id> --require sop       # 没真调用过 sop 就 exit 1
```

## 噪音（实测，不粉饰）

- 进程内单操作中位耗时 **0.5 ms**；`sop:selftest` 全跑约 45 s，因为它真的去启动解释器。
- 冷启动 CLI 为 48 ms/op → 一律进程内调用，不要 shell 出去。
- 只有 `code:*` 是慢的（要起解释器）：js ≈0.8 s、python ≈1.5 s、rust/c/java ≈2–3.6 s。
- 模型可见面刻意收窄：1 个工具名、描述约 2.0k 字符、schema 约 0.8k 字符；
  已裁掉 3 个无用量支撑的 op（`logic:table`、`sop:help`、`code:probe`）。
- 所有结果都有上限（`maxChars`/`top`/`max`），单次工具结果 0.1–1.8k 字符，不会刷屏。

## 隐私（务必读）

- **除了你明确要求 `web:*` 去取的URL，没有任何东西离开本机**：本包不含统计、崩溃上报、更新检查等任何回连。
- 所有出站请求先过 `priv:preflight`：拒绝非 HTTPS；拒绝 URL 内嵌 `user:pass`；拒绝私环/内网地址（防 SSRF）；
  剥离 `Authorization`/`Cookie`；把带机型指纹的 `User-Agent` 换成 `Mozilla/5.0 (compatible; sop/1.0)`；
  请求体含密钥直接否决；邮箱/手机号/身份证/`C:\Users\<你的用户名>` 先脱敏再发。
- 本地状态只在 `~/.dsh/sop/`（`mem.json`、`cache/`），不在仓库里，不会被提交。
- 会话遥测（`agent:*`）**默认关闭**：读 `~/.dsh/sessions` 必须显式设 `SOP_ALLOW_SESSIONS=1`（或自己传 `root`）。
  文档与测试里的密钥/邮箱/手机号都是合成占位串，非真实凭据。
- 一刀切关网：`SOP_OFFLINE=1`（引擎层直接拒绝 `web:*` 出网）。
- 环境变量：`SOP_HOME`、`SOP_MEM`、`SOP_CACHE`、`SOP_REF`、`SOP_LANG_TARGET`、`SOP_SESSIONS`、
  `SOP_ALLOW_SESSIONS`、`SOP_OFFLINE`、`SOP_NET`、`SOP_LANGS`。

## 能力边界

- `cite:check` 只核对字面与数值关系，不做语义蕴含判断。
- `logic:check` 是命题逻辑，超过 16 个原子直接拒绝而非近似。
- `code:xlate` 只覆盖声明式子集，控制流/推导式/解构会被标为残留。
- `sum:write` 会真改你指定的文件（先用 `dry:true`）；`lang:fix` 若会改变数字/汉字/词序则拒绝写入。
- `silence:*` 只是输出纪律：它从不声称模型"没有推理"，并禁止用 `...` 伪装思考
  （实测：多步题用省略号填充更差，57.1% vs 71.4%）。
- `silence:*` 关不掉思考。那是模型/路由参数，见 [docs/EFFORT.zh.md](./docs/EFFORT.zh.md)。

## 卸载

```bash
dsh plugin --profile desktop remove @dsm93721/dsh-superop
rm -rf ~/.dsh/sop          # 一并删除记忆与网络缓存
```

移除这个 bundle 会同时带走工具与 SOP Loop 预设。

## 目录结构

```
cordis.patch.yml      # 一个 patch，七行插入：tool-superop、tool-rel-0、tool-control、tool-blackboard、tool-algedonic、tool-outcome-typing、preset-soploop
lib/index.js          # 注册唯一的 sop 工具（不 import 宿主包）
lib/outcome-typing/index.js # 合并进来的根作用域 payload 失败分类器
lib/rel/*.js          # 实验性 REL-0 工具、soft 承诺账/闸门与数字遥测
lib/control/*.js      # 默认关闭的实验性控制行（加固的 C04b 树预算监控）
lib/blackboard/*.js   # 默认关闭的实验性文件黑板行（claim/notes/complete）
lib/algedonic/*.js    # 默认关闭的实验性异常咨询行
skills/c03a-review/SKILL.md  # 只读人工/独立 rater 清单
engine/*.mjs          # math/logic/cite/mem/code/priv/web/lang/sum/silence/telemetry/api
bin/sop.mjs           # 离线 CLI：--selftest / --batch / 单发
test/                 # 契约、schema 子集校验、预设组合体检 preset-check、裁剪校验、会话审计 session-check、思考电池 effort-battery、夹具
locale/{en,zh}.json   # Plugins 面板显示的 bundle 标题与说明
icon.svg              # bundle 图标
docs/                 # PRIVACY.md、NOISE.md、EFFORT（含中文版）、REL-0.md、CONTROL.md、BLACKBOARD.md、ALGEDONIC.md、OUTCOME-TYPING.md、METHOD.md
CHANGELOG.md          # 改了什么，以及支撑它的实测数字
.gitignore            # engine/mem.json 是本机运行态，永不入库
```

0.2.0 合并前，这里是三个 profile bundle：`@dsm93721/dsh-superop`（工具面）、`@dsm93721/dsh-sop-loop`
（`soploop` 预设）、`@local/dsh-falsify-mode`（`falsify` 预设）。这些行后来被本包吸收；后续增加了
`tool-rel-0`、`tool-control`、`tool-blackboard`、`tool-algedonic`，并在 0.8.0 用 `tool-outcome-typing`
吸收原独立的 `@local/dsh-outcome-typing` bundle。0.9.0 起移除 `preset-falsify`，仅保留 SOP Loop。

- **0.2.1** —— 原 `soploop` 预设的 `tool-fs-search` 行缺 `sampleOverCapGlobResults`（DSH 0.3.0-rc.4 起该键必填、无回退），
  导致选用该预设时组合失败、面板显示「加载失败」；现补 `false`，与内置 standard 预设一致。
- **0.2.2** —— `logic:check` 的 `steps[].from` 改为按 AST 同一性解析，前提原文、`given[i]`、0 基与 1 基数字引用都能认；
  无法判定的引用会抛错，并把接受形式与当前前提清单一起写进报错原文。
- **0.2.3** —— `math:date` 参数名写错时不再静默返回未偏移的日期；长写单位（`45 days`、`miles`）直接接受；
  工具方言改为写进说明而不是让模型试错。实测效果：调用 23→16、方言错 13→4、平均 token 123→91、正确率不变。
- **0.2.4** —— `soploop` 预设补齐内置创造模式（`cordis`）的工具面：`plugin_manager`、`cordis_inspect`、skill、
  `present`、`todo_write`、plan mode、delegation 与 workflow、`schedule`、compaction（Web 层把宿主的这些行整行
  禁掉了，预设不挂就等于没有——旧 `soploop` 连压缩后端都没有）。`dsh-doc` 的路径不再照抄 `baseUrl`
  （profile 目录下解析不到 `@deepseek-ai/*`，实测 MODULE_NOT_FOUND），改锚 `profileContext.installAnchor`，
  三级回退后拿不到就返回 `[]`：缺 skill 是降级，不是崩。新增 `test/preset-check.mjs` 守这套形状，当前 47/47。
- **0.3.0** —— 新增实验性 soft REL-0 行（`rel_bind`、`rel_verify`、`rel_status`、`rel_submit`、`rel_metrics`）。
  这是研究原型：数字测量来自可观测会话事件；沉默只是代理指标；自缚不是 OS 边界。现有 `sop` 操作与两个预设不变。

## 许可

MIT，见 [LICENSE](./LICENSE)。
