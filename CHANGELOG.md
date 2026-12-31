# Changelog

## 0.3.8

- **修复 DSH 0.4 事件解析**：`assistant/message` 的正文位于 `data.message.content`，守卫与 facts 现在优先读取该字段并兼容旧的 `data.content`
- **只读 text 块**：忽略 `reasoning` 块，避免把内部推理误当成已声明计划
- **修复 declare-first 误拒绝**：真实会话中的“计划：…”文本现在能被守卫识别，不再第一次动手就错误返回 deny
- **修复审计漏读**：`facts.preCallText` 能捕获真实计划文本，declare-first 与 explain-first 审计恢复有效
- **测试**：新增真实 DSH v4 事件结构的守卫、facts 与审计回归测试（43 条全部通过）

## 0.3.7

- **declare-first 改为过程纪律**：本轮首次非豁免工具调用前若没有匹配 `planPattern` 的 assistant 声明，`tools/pre-execute` 返回 `deny`，提示模型先补计划后重试；不再转人工审批。支持 policy 配置 `enforce: deny | remind | off`
- **策略参数全部来自 policy**：`maxExemptCalls`、`planPattern`、`exemptTools`、`exemptWords` 不再有插件内置默认值/清单；移除 guard 内置危险模式、`approval-gated` 内置模式，以及只读工具/豁免词的硬编码
- **审批只留给 policy 声明的风险动作**：守卫按 `requireApproval` 绑定的 `pattern/patterns` 触发 `ask`；reason/displayReason 带脱敏后的命令摘要。外发模式补充 `npm publish`、带参数的 `git push`、`gh api` 写操作、`gh release create` 等
- **红线硬阻止**：`enforce: deny` 的 policy 绑定直接 `deny` 且不回显命令（凭据、隐私等绝对禁止规则），不进入人工审批
- **审计同口径**：`declare-first` 按同一 policy 参数判定；带 `requireApproval` 的规则不再用聊天里的“同意/推吧”替代 DSH 审批记录；修复 `approval/decided` 按 callId 回填及 `allowed-once` 被误判
- **测试**：39 条全部通过（新增 declare-first、风险守卫、审批映射、schema 校验测试）

## 0.3.6

- **declare-first 豁免**：守卫与审计同口径
  - 只读工具（read/grep/glob/ls/list 等）不计数、不审批
  - `maxExemptCalls`（默认 2）内的动手操作直接放行；第 3 次起仍未声明才转审批
  - `planPattern` 现在真正生效：assistant 文本命中才算已声明
  - 用户显式豁免关键词（查一下/看一下/直接做/不用声明等）本轮跳过
  - 不做固定时间窗；新用户指令（turn/start）重置
- 审计 predicate 同步：只读不计、按 `preCallText` 匹配 `planPattern`、用户豁免词按轮生效
- 测试：新增 3 条 declare-first 守卫/审计测试（25 → 28）

## 0.3.5

- **unswept**：机械判据分母为 0 → `unswept`（未覆盖），汇总与面板新增该状态
- **空态**：无 policy 时「用示例模板开始」（examples/policy.starter.yaml）
- **AGENTS 体检 + 模型冲突**：死指针/长行/可机检建议；`/api/dsh-ruleset/conflicts` 用模型判 AGENTS↔policy 冲突
- **性能**：facts 解析增加按文件 mtime+size 的缓存（避免重复解压未变会话）
- **测试**：新增 agents / calibration / guard declare-first / unswept 测试（20 → 25）
- **AGENTS 管理**：新增 `lib/agents.js`（只读写托管段 `<!-- dsh-ruleset:begin/end -->`，写前备份）+ 路由 `/agents`、`/agents-save`；面板新增第四列「AGENTS.md」卡片（章节、字节/上限、托管标记、编辑器、超限警告）
- **规则卡片**：新增「查看审计清单」按钮，展开证据/上下文（最多 10 条）
- **declare-first 转审批**：宿主 `session/event` 跟踪每轮是否先声明，未声明时 pre-execute 返回 `ask`
- **模型复核校准**：`lib/calibration.js` 累积历史复核结果算一致性（非 kappa/准确率）
- **maxBytes**：注入器上限改为也能从 dsh-base 配置读取（实测 65536）
- **schema 与一致性**：`policy.rules[].object`（command/file/turn/session/record）与 `observe.denominator` / `observe.thresholdSource` 可选字段；hygiene 报告缺分母/缺阈值来源/与 AGENTS 重复的规则，以及宿主 `maxBytes` 与 AGENTS 字节数
- **避让**：`avoidWhenBundles`（探测到的 profile 若装了指定注入插件则自动 off）
- **门禁 CLI**：`scripts/audit.mjs --fail-on=violation,warn`（退出码 0/1；unknown 默认不计失败）
- **面板**：基线状态在工具栏下可见（已设 N 条 / 尚未设定）
- **行对象推断**：审计 payload 的每条规则带 `object`
- **改名**：`summary.judgeRate` → `summary.decidedRate`（它算的是非 unknown 行占比，不是模型复核比例）；面板兼容旧快照
- **分母显示**：报告中每条规则显示 `命中/可判定总量`，分母为 0 显式标 `n/a（分母为 0）`；面板同步
- **自省行**：每次审计在报告末尾输出「本轮发现 N 条 / 新增 A / 跳过重复 R / 合并重复 M（键累计 K）」；快照新增 `introspection` 字段
- **宿主 API 收口**：新增 `lib/compat.js`（section / tool / fetch route / event 四类调用集中）
- **冒烟脚本**：`scripts/smoke.mjs` —— Node 版本、模块加载、规则源、状态文件、可选路由探测，退出码 0/1

## 0.3.4

注入能力并入插件本身，并加版本更新提示。

- **默认注入**：`cordis.patch.yml` 的 `injectMode` 由 `off` 改为 `compact`；干净安装即可让规则进入上下文（此前默认不注入，属于分发缺陷）
- **并入原 dsh-standards 的能力**：新增 `includeHeader` 开关；policy 路径探测回退支持旧环境变量 `DSH_STANDARDS_POLICY`
- **更新提示**：新增 `lib/update.js` 与 `GET /api/dsh-ruleset/update`，面板头部显示「有新版本 vX（当前 vY）」；带 6 小时缓存、1.5 秒超时，失败静默
- 修复：`includeHeader: false` 时不再产生首行空行

## 0.3.1

Rule-authoring advice, and no more silent empty rule sets.

- `ruleset_advice` + `/api/dsh-ruleset/advise`: for every rule, checks whether the predicate can be evaluated **before** work starts (the long-task lesson), whether exemptions are written down, whether the audited object is scoped, and whether thresholds have a provenance
- tier advice: suggests redline / hard / soft with a reason
- one-click adopt per suggestion (`/api/dsh-ruleset/apply-advice`): append exemption text, add scope patterns, swap post-hoc predicates for `declare-first`, fill missing metric keys, or re-tier the rule
- new-rule form shows live writing hints (length, mandatory wording, threshold provenance, audited object, exemptions)
- policy load failures are no longer silent: reason goes to `.ruleset/load-error.log` and the panel shows which rule and which unknown predicate failed, instead of rendering zero cards

## 0.3.0

Governance metrics and a friendlier panel.

- ported OpenClaw's 2026-11-24 long-task revision: `declare-first` (declare a plan before work; short-task exemption requires single action + no external fetch + ≤2 calls) replaces the post-hoc `≥12 calls / ≥180s` gate, which could not be evaluated at start
- new `phase-gap`: a turn that runs longer than 30 minutes with no assistant output counts as silent progress
- bind coverage (overall + per tier) and evidence-ability (can this predicate point back to a seq or path?) reported in the health check
- panel: three-tier governance summary (judgeable / partial / not judgeable), first-run guide, drag hint, and "hit / sample" wording instead of a bare fraction

## 0.2.3

- README badges (npm version / weekly downloads / license / CI); dropped the "(draft)" label

## 0.2.2

- published to npm: `dsh plugin add dsh-ruleset`
- ships `docs/PREDICATE-PLAYBOOK.md` and `DEVELOPMENT.md` in the tarball

## 0.2.1

Community listing and documentation polish.

- **listed** in `awesome-dsh-plugin/awesome-dsh-plugin` under Security & Permissions (merged 2026-11-18, PR #16379)

- submitted to `awesome-dsh-plugin/awesome-dsh-plugin` (plugin-market index source) and `kejixiaoliang/awesome-dsh-plugins`
- READMEs list community submissions and the GitHub install command while npm publishing is unavailable

## 0.2.0

Rule authoring and verification, end to end.

- web panel (card grid, three columns: redline / hard / soft) with drag-and-drop re-tiering written back to `policy.yaml`
- one-sentence rule authoring: model picks the predicate, deterministic fallback when the model is unavailable, plus "explain this rule" (object / trigger / expectation / exception) via `ruleset_introspect`
- predicate set now 15: added `never`, `per-turn-cap`, `wal`, `bypass`, `approval-gated`, `permission-change`, `job-dangling`, `command-audit`, `change-gate`, `doc-refs`, `explain-first`
- red-line guard: `tools/pre-execute` returns `ask` for `sudo`, `chmod 777`, `curl | sh`, system-path writes and credential-shaped strings; hits logged to `.ruleset/guard.log`
- findings with lifecycle (`open/fixed/accepted/false_positive/superseded`); triaged findings subtract from hit counts and are never deleted; 15s incident merging; stable keys; 7-day supersede
- baseline significance: two-proportion z-test (`|z| < 1.96` = no meaningful change), per-rule direction shown in the panel
- injection fingerprinting: `.ruleset/injected.log` records every distinct injected rule text
- rule hygiene: duplicates, conflicts, rules without predicates, injected token cost
- ownership guarantees: `AGENTS.md` read-only; `policy.yaml` written only on explicit action, backed up to `.ruleset/backups/` with one-click rollback and export
- docs: `docs/PREDICATE-PLAYBOOK.md` (lessons that came from real false positives) injected as a short section and readable via `ruleset_playbook`
- 20 tests, including a plugin-load smoke test and guard behaviour tests; GitHub Actions on Node 22/24
- transport: HTTP routes are thin adapters over a single `service.js`; a `/ruleset` host command provides a fallback where routes are unavailable

## 0.1.0

- one policy file drives prompt injection and three-value checks
- 9 predicate types: regex, path-boundary, field-presence, sequence-order, count-threshold, requires, turn-condition, duration, metric
- policy validation on load (zero dependency); invalid policy → unknown, never falls back
- legacy split by file mtime; daily snapshot is out of scope for this package
- 12 tests: validation + predicate behaviour
- alignment vs a hand-written collector set: 8/10 identical, 2 differ in evidence granularity
