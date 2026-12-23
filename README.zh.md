# dsh-superop（`sop`）— DeepSeek Harness 的确定性外置工具面（中文说明）

一个 DSH 插件，注册**一个**工具 `sop`，暴露约 29 个操作：高精度算术、命题逻辑判定、引用抗幻觉核对、
外置记忆、真实代码执行、中英 token 成本、带隐私守门的网络抓取、账本写入、自身工具调用遥测。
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

# C. 再装「证伪循环」agent 预设（可选，但这才是我们跑的那套模式）
dsh plugin --profile desktop add /绝对路径/dsh-superop-main/presets/falsify-loop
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
dsh --profile desktop --dump-config | grep superop     # 应出现 - id: tool-superop
node bin/sop.mjs --selftest                           # 期望 {"pass":109,"fail":0,...}
node test/contract.mjs                                # 期望 18/18 PASS
node test/schema-check.mjs                            # 期望 violations=0
```

重启应用（或在 Plugins 面板中操作，启用 HMR 时可直接热加载）。之后模型侧只看到一个工具 `sop`。

## 可调用清单

| op | 作用 | 需联网 | 写本地 |
|---|---|---|---|
| `math:eval\|stats\|unit\|int\|hash\|date` | 60 位定点算术、统计、单位、大整数、哈希、日期 | 否 | 否 |
| `logic:check\|table` | 真值表蕴含判定＋反例赋值、前提矛盾、冗余前提、逐步审计 | 否 | 否 |
| `cite:check` | 声明 vs 来源对账：关键词覆盖、数字必现、最高级数值比对 | 否 | 否 |
| `mem:op` | put/get/search/list + `slice`（带行号与哈希的文件切片） | 否 | 是（`~/.dsh/sop/mem.json`） |
| `code:check` | 真机语法检查＋风险规则＋输入输出用例回归 | 否 | 临时文件 |
| `code:xlate\|parity` | js↔python 子集互译；parity＝双语同跑同输入比输出 | 否 | 临时文件 |
| `priv:scan\|preflight` | 检出密钥/PII/本机路径；出站预检（放行或否决，头被剥） | 否 | 否 |
| `web:search\|fetch\|grab\|read\|cache` | Bing 检索、抓取、同源扒取（查 robots）、带锚点阅读 | **是** | 缓存 `~/.dsh/sop/cache` |
| `lang:cost\|check\|fix\|pair\|calib` | 中英 token 成本、混排风格体检、无损规范化、同义对保真 | 否 | 仅当你传 `target` |
| `sum:round\|lesson\|write` | 账本体检、候选规律抽取去重、按节幂等写入并自检 | 否 | 仅你指定的文件 |
| `silence:gate\|calib\|dots\|policy` | 把问题路由到 DIRECT/THINK/REFUSE/CORRECT，并按电池标定 | 否 | 否 |
| `agent:tools\|subagents\|waste` | 实测自己的工具使用：次数、失败率、p50/p95 延迟、浪费 KB | 否 | **读会话日志，默认关闭** |
| `sop:selftest` | 跑整套自测（109 项离线；另 17 项由环境变量门控） | 否 | 否 |

批量：`{"jobs":[{"op":...,"args":{...}}, ...]}` —— 一次调用多操作，逐项返回 `ok`/`err`，只读操作并发执行。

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

## 卸载

```bash
dsh plugin --profile desktop remove @dsm93721/dsh-superop
rm -rf ~/.dsh/sop          # 一并删除记忆与网络缓存
```

## 目录结构

```
cordis.patch.yml      # 把 ./lib/index.js 作为插件装载
lib/index.js          # 注册唯一的 sop 工具（不 import 宿主包）
engine/*.mjs          # math/logic/cite/mem/code/priv/web/lang/sum/silence/telemetry/api
bin/sop.mjs           # 离线 CLI：--selftest / --batch / 单发
test/                 # 契约测试（假 ctx）、宿主 JSON-Schema 子集校验、裁剪校验、夹具
presets/falsify-loop/ # agent 预设：假设→证伪判据→限时实验→账本，并挂载 sop
docs/                 # PRIVACY.md、NOISE.md
```

## 许可

MIT，见 [LICENSE](./LICENSE)。
