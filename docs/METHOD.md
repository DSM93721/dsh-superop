# Difficult-problem methodology / 难题工作法

Since 0.10.0 this method is part of the **SOP Loop** preset persona (`cordis.patch.yml` →
`preset-soploop` → `persona.prefix`). It is also written into the workspace `LAB.md` experience ledger so
the practice and the reusable lesson live together. It is prompt-level discipline, not an engine sandbox
or hard scheduler.

1. **Free association first / 先自由联想.** When a problem is hard or research stalls, diverge without
   premature judgment: list many directions, analogies, counterexamples, red flags and unexpected paths.
   Don't mistake the first reaction or the most expensive plan for the answer.
2. **Set a big goal / 立大目标.** Converge on one goal expressed as a verifiable criterion. State the
   scope, what you will not do, and what evidence would count as failure.
3. **Decompose / 拆小目标.** Turn the big goal into small goals or a task tree. Label each with cost
   (tokens, compute, wall-clock, dependencies) and feedback speed.
4. **Start cheap and fast / 从低成本、快反馈开始.** Pick the task with the lowest cost, fastest feedback
   and highest power to kill a wrong assumption. Do not start with the most expensive experiment.
5. **Record and loop / 回写经验并循环.** After each small task, write the result and reusable lesson into
   `LAB.md` (`## 循环` / `## 经验`), including failures and counterexamples. Let evidence decide whether
   to revise the decomposition or the goal; stop only when the goal criterion is satisfied by data.

Anti-patterns: throwing more compute/agents at a stuck problem, listing grand visions without a
verifiable criterion, choosing the priciest route before decomposing cost/feedback speed, filtering too
early in free association, or hiding failed attempts instead of writing them into the experience ledger.
