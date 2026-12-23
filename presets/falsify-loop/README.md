# SOP Loop preset / 证伪循环预设

Agent preset `soploop` — pick it in the session's mode selector.

**EN.** It gives you: hypothesis → falsification criterion → time-boxed experiment → verdict → ledger,
with `sop` as the default oracle (math, logic, citation audit, code execution, file slices, network fetch
behind the privacy gate) and the silence discipline (route DIRECT / THINK / REFUSE / CORRECT before
producing anything; no fake `...` reasoning). Composition is deliberately small: fs, search, shell,
jobs, goal, one subagent pair, web, and `sop`. It enforces nothing by itself — the persona shapes
behaviour; `sop:selftest` verifies the tool surface.

**中文。** 这是一个 agent 预设，在会话的模式选择器里选 `SOP Loop` 即可。它把「假设→可证伪判据→限时实验→
判定→记账」的循环、`sop` 工具优先（算术/逻辑/取证/代码/文件切片/联网一律走工具，不接受脑算结论）、
以及沉默纪律（先 `silence:gate` 定档：DIRECT/THINK/REFUSE/CORRECT，禁止用 `...` 伪装思考）写进 persona。
挂载的工具组合刻意收窄。注意：预设只是行为约束，不强制执行；工具面正确性请用 `sop:selftest` 验证。

## Install / 安装

```bash
dsh plugin --profile desktop add github:DSM93721/dsh-superop        # the tool surface / 工具面
dsh plugin --profile desktop add ./dsh-superop/presets/falsify-loop # this preset / 本预设
```

Then restart (or hot-reload via the Plugins panel) and select **SOP Loop**.
重启（或在 Plugins 面板热加载）后选择 **SOP Loop** 模式。

## Limits / 边界

- The persona loads up to 16 KiB; tool results are pruned by the host above its configured threshold.
- Long-running goals are capped by the goal's own round limit; exhaustion records a blocker.
- Falsification criteria are still the model's own — nothing here proves an experiment tests its hypothesis.
- After a session resume/fork the goal stays disarmed until a human asks to resume it.
