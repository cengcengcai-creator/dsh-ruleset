# dsh-ruleset

**Turn working rules into observable evidence: one policy drives both prompt injection and three-value auditing.**
Current version `0.3.8` (not yet published to npm). 0.3.8 fixes declare-first false denials and audit misses caused by reading the wrong field of DSH 0.4 `assistant/message` events. 0.3.7 makes declare-first a process discipline — deny the first non-exempt tool call, ask the model to state a plan, then retry — instead of a human approval prompt. Human approvals come only from risk actions declared with `requireApproval` in policy and include a redacted command summary. See "Approval and declaration (0.3.7)" below.

> It audits **agent behaviour**, not plugin quality. For plugin conformance use `PerryLink/dsh-standards` (ENTRY/FLOW/BOOST).

![Ruleset panel](https://raw.githubusercontent.com/cengcengcai-creator/dsh-ruleset/main/docs/assets/panel.webp)

## What DSH defines vs what this plugin adds

- `AGENTS.md` / `CLAUDE.md`: **native to DSH**. Loaded from broad to narrow along the directory chain, delivered as a user-role message, truncated silently inside the `maxBytes` budget, and ignored entirely above `maxSourceBytes` (1 MB by default).
- `SKILL.md`: **native to DSH**, loaded on demand and outside the standing budget.
- `policy.yaml`: **not part of DSH**. It is this plugin's convention — structured rules are what make per-rule verdicts and auditing possible at all.

So this plugin adds a judgeable rule layer next to the native instruction layer. Uninstall it and `AGENTS.md` is untouched; `policy.yaml` is just your own file. DSH has never defined a policy file.

## Three-minute check

1. **Install**: `dsh plugin --profile web add dsh-ruleset`, restart the host. Expect a **Ruleset** icon in the sidebar.
2. **Run**: ask the agent for `ruleset_audit`, or press "Re-audit" in the panel. Expect verdict counts (pass / violation / warn / stat / unknown) and a per-rule list, not an error.
3. **Look**: open the panel. Expect five status cards, a violation trend, and rule cards grouped by red line / hard / soft — each expandable to its evidence.

If step 2 says "no rule source", there is no `policy.yaml` yet: create one with `ruleset_init` from `AGENTS.md`, or add a rule in the panel.


---

## The problem

Writing a rule down is not the same as following it. Most plugins either inject rules into the prompt (nobody knows if they are obeyed) or measure usage and context (nobody measures compliance). The missing middle is: **did the agent actually do what the rules say?**

`dsh-ruleset` uses one `policy.yaml` for two jobs:

1. **inject** — render rules into a system-prompt section, hot-reloaded, deduped against `AGENTS.md`
2. **audit** — read native DSH session events and score each rule `pass / warn / violation / stat / unknown`, with every verdict pointing back to a `seq` or file path

Two hard contracts:

1. `unknown` is never read as `pass`
2. every violation must point at evidence; if it cannot, no verdict is given

---

## Scope

**Good fit**

1. You already have `AGENTS.md` or `policy.yaml` rules and want to know if they are followed
2. You need to explain “why was yesterday fine and today worse” — baselines and significance tests stop noise from reading as regression
3. You want pre-execution approval on red lines (delete / outbound / credentials)

**Poor fit**

1. Rule-library management (which rules apply, categories, syncing into AGENTS) — that is a different tool class
2. Full interception of every violation — only red lines get a pre-execute gate; the rest is detection
3. Teams unwilling to write structured rules — prose rules can be extracted but not automatically turned into predicates

---

## In order of use

### 1. Install

```bash
# npm (recommended since 0.3.1)
dsh plugin --profile web add dsh-ruleset

# or straight from GitHub
dsh plugin --profile web add github:cengcengcai-creator/dsh-ruleset
```

Restart the host afterwards (desktop app, or the web/headless process).

### 2. Confirm it loaded

1. A **Ruleset** icon appears in the sidebar and the panel opens
2. `ruleset_audit` returns a report instead of an error
3. When there is no data yet the panel says so explicitly — it never fakes a blank success

### 3. Decide where rules come from

1. **`policy.yaml`** (explicit path → env var → `~/.dsh/workspace/policy.yaml`) — used as-is
2. **only `AGENTS.md`** — extracted into a draft: injected, never judged, every rule marked “draft unconfirmed”
3. **neither** — everything `unknown`, and the report says “no rule source”

```bash
node scripts/extract.mjs AGENTS.md policy.draft.yaml
```

### 4. Write the first rule

1. Type one sentence in the panel (e.g. “ask me before deleting anything outside the workspace”)
2. “Generate predicate” calls `ruleset_parse`: the model turns the sentence into a `bind` **and** explains what it will actually check
3. Keep it, or pick a predicate type manually

Sixteen predicate types: `path-boundary` · `field-presence` · `count-threshold` · `turn-condition` · `sequence-order` · `requires` · `duration` · `metric` · `regex` · `never` · `per-turn-cap` · `wal` · `change-gate` · `bypass` · `explain-first` · `doc-refs`

`ruleset_advice` checks each rule before you save: is the predicate evaluable **before** the action, are exemptions stated, does every threshold have provenance, is the object narrow enough. `policy.yaml` is backed up before every write and can be rolled back.

### 5. Rule hygiene

`ruleset_hygiene` reports duplicates, rules with no predicate, oversized rules, token cost, and predicate coverage by tier (red line / hard / soft).
Coverage is not a KPI: soft rules are *supposed* to stay prompt-only.

### 6. Run an audit

```text
ruleset_audit { window_hours: 720 }
```

Each rule gets a status, hits / base / rate, evidence, findings, and a significance comparison against the stored baseline (two-proportion z-test).

### 7. The panel

Rules list, edit/create, predicate generation, hygiene, audit, trends, finding triage, backups. Panel and tools share one implementation (`lib/service.js`), so they never disagree.

### 8. Triage findings instead of deleting them

`open / fixed / accepted / false_positive / superseded`. False positives are marked, never deleted, so the baseline still accounts for them.

### 9. Baselines

The first audit becomes the baseline. Later audits report “significantly worse / better / no significant difference / insufficient sample”. Insufficient sample is INCONCLUSIVE, never “unchanged”.

### 10. Red-line guard (optional)

Red-line rules can ask for approval at `tools/pre-execute`; a refusal blocks the action. Only red lines are gated — blanket interception belongs to the host sandbox.

### 11. Export, backup, rollback, uninstall

`ruleset_export` emits JSONL consumable by external auditors; `.ruleset/backups/` snapshots every policy write; uninstalling restores the prompt exactly, because `AGENTS.md` is never modified.

---

## Tools and routes

Tools: `ruleset_audit` · `ruleset_init` · `ruleset_parse` · `ruleset_advice` · `ruleset_introspect` · `ruleset_playbook`.

Routes: `/api/dsh-ruleset/{report,audit,rules,add-rule,update-rule,remove-rule,parse,suggest,advise,apply-advice,hygiene,dedupe,baseline,finding-status,guard-log,injected,introspect,judge,export,backups,restore,init,set-tier,predicates}`.

---

## Measured effect (this machine, 2026-12-01)

Sample: 29 sessions / 587 turns / 2,405 commands / 71 file writes over 720 hours; 25 rules.

| Metric | Value |
|---|---|
| Verdicts | pass 9, violation 2, warn 4, stat 4, unknown 6 |
| Predicate coverage | 0.92 |
| Machine-decided share | 0.76 |
| Tests | 20 passing |

Typical problems it catches: out-of-workspace deletion without approval, rules with no predicate, duplicate rules, thresholds without provenance.

---

## Expectations

1. **First run**: see your coverage, which rules are permanently `unknown`, which are duplicated
2. **After a week**: baselines become meaningful, so you see trends rather than single-day noise
3. **Do not expect**: it will not make your agent obedient; it makes obedience visible

---

## Limitations

1. **Chat-level approvals are invisible** — “yes, go ahead” in conversation is not an approval record; such commands read as unconfirmed
2. **Semantic rules stay unknown** — by design, not unfinished
3. **The model judge is uncalibrated** — reference only, no kappa study
4. **No hot reload of plugin code** — restart the host
5. **Historical files are split as legacy** by mtime, so past violations are not retro-judged
6. **Client slot props cannot be queried** — panel layout follows the known slot contract and may need updating after host upgrades
7. **No interception claim** beyond the red-line guard

---

## Design principles

1. One policy drives injection and judging, so the two can never drift apart
2. Three-value contract: `unknown` is not `pass`; no evidence means no verdict
3. The plugin never owns your files: `AGENTS.md` read-only, `policy.yaml` written only on explicit action, always backed up
4. Pluggable: registration goes through `effect`; uninstalling restores the prompt
5. Injection is deduped against `AGENTS.md`

---

## Methodology and origin

The four-tier enforcement model (interception / exit gate / detection / prompt-only) and “detectable is not blocked” live in [agent-rule-enforcement](https://github.com/cengcengcai-creator/agent-rule-enforcement); this package is the detection tier. Its JSONL export is consumed directly by that repo's `audit_events.py`.

Developed by an **AI agent** through real operation and correction against failures, not hand-authored as a prompt template.

## Community listings

1. [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) (security, merged)
2. [kejixiaoliang/awesome-dsh-plugins](https://github.com/kejixiaoliang/awesome-dsh-plugins/pull/223) (PR pending)


## Approval and declaration (0.3.7)

- **declare-first is a process discipline**: a non-exempt tool call made before an assistant message matches `planPattern` is denied; the model states its plan and retries, without a human approval prompt
- **Policy owns the parameters**: `enforce: deny | remind | off`, `maxExemptCalls`, `planPattern`, `exemptTools`, and `exemptWords`
- **Risk-only approvals**: only binds with `requireApproval` trigger `ask`, and the reason includes a redacted command summary
- **Audit parity**: tool exemptions, declaration matching, and approval evidence use the same policy fields; chat text such as "push it" is not a substitute for a DSH approval record
- **Hard redlines**: binds with `enforce: deny` (credentials, privacy, etc.) are blocked directly without echoing the command and never enter human approval

## AGENTS management & audit improvements (0.3.5)

- **AGENTS column**: right-hand column with per-section cards (expandable full text), labelled "host-injected · user message", shows bytes / injector cap (`maxBytes`) and an overflow warning
- **Managed-block editor**: only reads/writes between `<!-- dsh-ruleset:begin --> … <!-- dsh-ruleset:end -->`; every write backs up to `.ruleset/backups/agents-*.md`
- **AGENTS diagnostics**: dead pointers, long lines, machine-checkable sentence suggestions (proposals only)
- **Cross-source conflicts (model)**: button asks the model whether AGENTS and policy directly contradict
- **unswept status**: mechanical rule with zero denominator reports `unswept` instead of pass
- **Audit modal**: clicking a rule card still expands its details; "查看审计清单" opens a standalone plain-language modal, raw commands folded
- **Model-judge calibration**: accumulated verdicts give historical consistency (not kappa / accuracy)
- **Gate CLI**: `node scripts/audit.mjs --fail-on=violation` (exit 0/1, unknown never fails by default)
- **Smoke script**: `node scripts/smoke.mjs`
- **Empty state**: "用示例模板开始" creates a starter policy when none exists
- **Compat layer**: `lib/compat.js` centralises host API calls
