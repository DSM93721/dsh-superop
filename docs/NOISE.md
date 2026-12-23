# Noise & cost budget / 噪音与开销预算

All numbers below were measured on this machine (`node bin/sop.mjs --selftest`, `agent:tools` over real
DSH session logs). Your absolute numbers will differ; the *ratios* are the point.

## EN

### Where cost comes from

| source | measured | implication |
|---|---|---|
| model-facing tool schema | 1 tool name; description ≈ 2.0k chars; parameters schema ≈ 0.8k chars | charged once per request that declares the tool, and cached; do **not** split into many tools |
| one op, in-process | median 0.5 ms | negligible; batching is about round-trips, not CPU |
| same op via cold CLI | 48 ms/op | ~100× worse → never shell out to run the engine |
| one tool result payload | 0.1–1.8k chars | bounded by `maxChars`/`top`/`max`; nothing dumps a whole file |
| `code:check` js | ≈0.8 s | interpreter spawn dominates |
| `code:check` python | ≈1.5 s | ditto |
| `code:check` rust/c/java | 2–3.6 s | compile+run; use only when the language matters |
| `code:probe` full sweep | ≈6.3 s before memoisation; ≈1.9 s memoised, concurrent | pruned from the model-facing enum (unused) |
| `agent:tools` over 40 sessions | 26.3 s | **fixed** to recent-N sessions → 0.65 s |
| `web:fetch` first hit | 0.7–1.1 s | network |
| `web:fetch` cache hit | 0 ms network, reported `ms:0`, `storedMs` kept | repeat reads are free |
| unreachable host | ≈6–10.5 s once, then `<50 ms` via negative cache (600 s) | one failure is enough; don't retry the same domain |
| whole `sop:selftest` | 124 offline checks ≈ 50 s (141 total, 17 gated behind env flags) | it really spawns interpreters; run it at install time, not in a loop |

### Pruned as noise (evidence-based)

`logic:table` (redundant: `logic:check` already emits counterexample assignments), `sop:help`
(duplicates the tool description), `code:probe` (6.3 s and unused in real sessions). Pruning cut the
schema from 1103 → 768 chars and removed the slow path from the model's menu. Pruned ops still answer with
a per-item `pruned:` error inside a batch instead of failing the batch.

### Rules of thumb to stay quiet

1. **Batch.** One call with `jobs:[...]` instead of N calls; each round-trip re-sends the schema context.
2. **Bound output.** Pass `maxChars`, `top`, `max`. Default caps exist; shrink them further when scanning.
3. **Don't poll.** `web:*` caches; `agent:*` memoises; re-calling for the same fact is pure waste.
4. **Let the tool be the oracle, not the notebook.** Ask for the verdict (`ENTAIL=INVALID`, `CEX=A=F B=T`),
   don't ask it to print a file and then re-read the printout.
5. **Skip thinking when the gate says so.** `silence:gate` measured 49.2% fewer completion tokens with no
   accuracy loss on routed items; trivial questions should be answered directly (raw measured: 100% correct
   at 2 tokens vs 38 tokens with chain-of-thought).

## 中文

### 开销来自哪里

| 来源 | 实测 | 结论 |
|---|---|---|
| 模型侧工具声明 | 1 个工具名；描述约 2.0k 字符；参数 schema 约 0.8k 字符 | 每次带该工具的请求都会带上，且可缓存；**别拆成多个工具** |
| 单 op（进程内） | 中位 0.5 ms | 可忽略；批处理省的是往返，不是 CPU |
| 同一 op 走冷 CLI | 48 ms/op | 慢约 100× → 不要 shell 出去调引擎 |
| 单次工具结果体积 | 0.1–1.8k 字符 | 由 `maxChars`/`top`/`max` 限死，不会整文件倒出 |
| `code:check` js / python | ≈0.8 s / ≈1.5 s | 解释器启动占大头 |
| `code:check` rust/c/java | 2–3.6 s | 要编译；只在语言本身是重点时用 |
| `code:probe` 全量 | 记忆化前 ≈6.3 s，之后 ≈1.9 s | 已从模型可见枚举裁掉（无用量） |
| `agent:tools` 扫 40 个会话 | 26.3 s | **已修**为只看最近 N 个会话 → 0.65 s |
| `web:fetch` 首次 | 0.7–1.1 s | 网络成本 |
| `web:fetch` 命中缓存 | 网络 0 ms（返回 `ms:0`，历史耗时存 `storedMs`） | 重复读免费 |
| 不可达域名 | 首次 ≈6–10.5 s，之后 600 s 内 <50 ms 直接短路 | 失败一次就够，别重试同域 |
| 整套自测 | 124 项离线 ≈50 s（共 141 项，17 项由环境变量门控） | 真的会起解释器；装在安装时跑，别在循环里跑 |

### 已按证据裁掉的噪音

`logic:table`（与 `logic:check` 冗余，后者已给反例赋值）、`sop:help`（与工具描述重复）、`code:probe`
（6.3 s 且真实会话从未用到）。裁剪后 schema 从 1103 → 768 字符。批量里若仍调用被裁 op，只对该项返回
`pruned:` 错误，不整批失败。

### 保持安静的习惯

1. **批处理**：一次 `jobs:[...]` 代替 N 次调用，每次往返都会重带上下文。
2. **限制体积**：显式传 `maxChars`/`top`/`max`；默认有上限，扫描时再收紧。
3. **别轮询**：`web:*` 有缓存、`agent:*` 有记忆化，为同一事实重复调用纯属浪费。
4. **让工具当判官，不当笔记本**：要结论（`ENTAIL=INVALID`、`CEX=A=F B=T`），而不是让它把文件打出来再读一遍。
5. **该沉默就沉默**：`silence:gate` 实测在被路由题上省 49.2% completion token 且准确率不降；
   简单题直出即可（裸模型实测：跳链 2 token 100% 正确，带思维链 38 token 同样 100%）。
