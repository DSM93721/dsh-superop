# Privacy

## EN

**Data flow, exhaustively.**

1. *Inbound to your machine*: nothing. The package has no update check, no analytics, no telemetry, no
   remote code loading. It only reads files your model explicitly asks it to read.
2. *Outbound*: only when the model calls `web:search` / `web:fetch` / `web:grab` / `web:read`. Each call is
   pre-flighted by `priv:preflight`, which:
   - refuses non-`https:` schemes, `user:pass@` in the URL, and loopback/RFC1918/link-local targets (SSRF);
   - refuses hosts outside your `allow` list, if you pass one;
   - strips `authorization`, `cookie`, `proxy-authorization`, `x-api-key`, `api-key`, `set-cookie`;
   - replaces a fingerprinting `User-Agent` with `Mozilla/5.0 (compatible; sop/1.0)`;
   - refuses a request whose query contains a secret-looking key (`api_key`, `token`, `sig`, …);
   - scans and redacts the body: `sk-…`, `ghp_…`, `AKIA…`, JWTs, `Bearer …`, credential filenames,
     emails, CN mobile numbers, CN ID numbers, `C:\Users\<you>`, `/home/<you>/`;
   - reports back exactly what *would* be sent (`headersSent`, `queryKeys`, `bodyChars`) so you can audit it.
3. *Written to disk*: `~/.dsh/sop/mem.json` (your notes) and `~/.dsh/sop/cache/` (fetched pages, only for
   HTTP < 400). Both are outside the repo and git-ignored.
4. *Reads your session logs*: only `agent:tools|subagents|waste`, and only if you set
   `SOP_ALLOW_SESSIONS=1` (or pass an explicit `root`). Otherwise the op throws a `privacy:` error.

**Switches**

| want | how |
|---|---|
| no network at all | `SOP_OFFLINE=1` |
| allowlist of sites | pass `pref:{ allow: ['arxiv.org'] }` on any `web:*` call |
| move state elsewhere | `SOP_HOME=/some/path` (or `SOP_MEM`, `SOP_CACHE`) |
| wipe everything | `rm -rf ~/.dsh/sop` |

**Not guaranteed**: the plugin cannot protect you from the model *choosing* to send something. It only
refuses to send it through `web:*`. Model→provider traffic is your provider's business, configured by you.

## 中文

**数据流向，逐项列清。**

1. *入站*：没有。本包不检查更新、不做统计、不上报遥测、不加载远程代码；只读模型明确要求读的文件。
2. *出站*：仅在模型调用 `web:search/fetch/grab/read` 时发生，且每次都先过 `priv:preflight`：
   拒绝非 https、拒绝 URL 内嵌 `user:pass`、拒绝私环/内网/链路本地地址（防 SSRF）；
   若你传了 `allow` 白名单，名单外一律拒绝；剥离 `authorization`/`cookie`/`x-api-key` 等敏感头；
   把带机型指纹的 `User-Agent` 换成通用串；拒绝 query 里带疑似密钥参数的请求；
   对请求体扫描并脱敏（`sk-…`、`ghp_…`、`AKIA…`、JWT、`Bearer …`、凭据文件名、邮箱、手机号、
   身份证号、`C:\Users\<你>`、`/home/<你>/`）；并把**实际会发出去什么**原样回显（`headersSent`、
   `queryKeys`、`bodyChars`）供你审计。
3. *落盘*：只有 `~/.dsh/sop/mem.json`（你的记忆条目）和 `~/.dsh/sop/cache/`（抓取缓存，仅缓存 2xx/3xx）。
   都在仓库之外，且已在 `.gitignore` 中。
4. *读你的会话日志*：只有 `agent:tools|subagents|waste`，且必须你显式设 `SOP_ALLOW_SESSIONS=1`
   （或自己传 `root`）；否则该操作直接抛 `privacy:` 错误。

**开关**：完全禁网 `SOP_OFFLINE=1`；站点白名单在调用里传 `pref:{allow:[…]}`；改数据目录 `SOP_HOME`
（或 `SOP_MEM`/`SOP_CACHE`）；清空一切 `rm -rf ~/.dsh/sop`。

**不保证的部分**：本插件无法阻止模型"自己决定"要发什么，它只保证经由 `web:*` 的出站必须过守门；
模型与你所选 provider 之间的流量由你自己的配置决定，与本包无关。
