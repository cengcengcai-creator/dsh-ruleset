# dsh-ruleset

**把「工作纪律」变成可观测证据：一份 policy 同时驱动提示词注入与三值审计。**
当前版本 `0.3.8`（待发布 npm）。0.3.8 修复 DSH 0.4 `assistant/message` 嵌套内容读取导致的 declare-first 误拒绝与审计漏读。0.3.7 把 declare-first 改为“未声明就拒绝本次工具调用、提示模型先补计划”的过程纪律（不再占用人工审批），审批只来自 policy 中 `requireApproval` 的高风险动作并带脱敏命令摘要；参数与审计口径同步。0.3.5 带来：默认注入、AGENTS.md 托管段管理与体检、模型冲突检查、未覆盖（unswept）状态、模型复核校准、门禁 CLI 与冒烟脚本、空态模板。

> 审计的是 **agent 的行为**，不是插件的质量。插件规范请用 `PerryLink/dsh-standards`（ENTRY/FLOW/BOOST）。

![Ruleset 面板](https://raw.githubusercontent.com/cengcengcai-creator/dsh-ruleset/main/docs/assets/panel.webp)

## 官方定义 vs 本插件约定

- `AGENTS.md` / `CLAUDE.md`：**DSH 原生**。按目录从宽到窄加载，以 user 角色消息注入；`maxBytes` 预算内**静默截断**，单文件超过 `maxSourceBytes`（默认 1 MB）直接忽略。
- `SKILL.md`：**DSH 原生**，按需加载，不占常驻预算。
- `policy.yaml`：**不是 DSH 的一部分**，是本插件的约定。它把规则变成结构化数据，才有可能逐条判定与审计。

所以本插件是在原生指令层之外，加了一个“可判定的规则层”。卸载插件后 `AGENTS.md` 原样不动，`policy.yaml` 只是你自己的文件；官方从未定义过 policy 这个文件。

## 3 分钟验证

1. **装**：`dsh plugin --profile web add dsh-ruleset`，重启宿主。预期：侧栏出现 **Ruleset** 图标
2. **跑**：对话里让 agent 调 `ruleset_audit`，或面板点「重新审计」。预期：返回状态计数（通过/违规/待查/统计/未知）与逐条规则，而不是报错
3. **看**：点开面板。预期：顶部 5 张状态卡 + 违规趋势 + 按红线/硬约束/软规则分组的规则卡片，每条能点开看证据

若第 2 步返回「无规则来源」：说明还没有 `policy.yaml`，先在面板点「规则建议/初始化」或用 `ruleset_init` 从 AGENTS.md 生成草稿。


---

## 它解决什么问题

规则写下来 ≠ 会被遵守。市面插件分两类：一类把规则注入提示词（写进去了，但没人知道守没守），一类做用量/上下文观测（测了开销，但不测合规）。缺的是中间这段：**规则说了，到底做到没有**。

dsh-ruleset 用一份 `policy.yaml` 同时做两件事：

1. **注入**：把规则渲染成 system prompt 段落，热更新，且与 `AGENTS.md` 去重
2. **审计**：读 DSH 原生会话事件，按规则给 `pass / warn / violation / stat / unknown`，每条结论都能指回 `seq` 或文件路径

两条硬契约：

1. `unknown` 永远不得读作 `pass`（没有数据源或样本不足就如实说不知道）
2. 每条 violation 必须能指回证据，指不到就不给结论

---

## 适用范围

**适合**：

1. 已经有一份 `AGENTS.md` 或 `policy.yaml` 规则的人，想确认 agent 实际有没有照做
2. 团队里要解释「为什么昨天还好今天变差了」——它带基线显著性，避免拿噪声当回归
3. 想给红线（删除/外发/凭据）加执行前审批的人

**不适合**：

1. 只是想管规则库（哪条生效、怎么分类、怎么同步进 AGENTS）——那是 `dsh-rules` 一类工具的事
2. 想要强制拦截一切违规——本插件只在红线类做执行前审批，其余是检测层，不宣称阻断
3. 完全不想写结构化规则的人——只有散文规则时，能抽取但不能自动变成判据

---

## 按操作顺序

### 1. 安装

```bash
# npm（推荐，0.3.1 起）
dsh plugin --profile web add dsh-ruleset

# 或 GitHub 直装
dsh plugin --profile web add github:cengcengcai-creator/dsh-ruleset
```

装完重启宿主（桌面端重启 App，web/headless 重启进程）。插件目录需要能解析 `@deepseek-ai/dsh-tools` 与 `js-yaml`。

### 2. 确认它真的加载了

1. 侧栏出现 **Ruleset** 图标，点开能看到面板
2. 对话里让 agent 调 `ruleset_audit`，返回报告而不是报错
3. 面板「刷新」能读到数据；没有任何数据时，会明确显示“还没有报告”，不会假装空白成功

### 3. 决定规则从哪来

插件按三级解析，顺序固定：

1. **`policy.yaml`**（显式路径 → 环境变量 → `~/.dsh/workspace/policy.yaml`）：直接用
2. **只有 `AGENTS.md`**：自动抽取成草稿，注入但不判定，每条标“草稿未确认”
3. **两者都没有**：全部 unknown，并明确报“无规则来源”

想从草稿升级成正式规则：

```bash
node scripts/extract.mjs AGENTS.md policy.draft.yaml
# 删掉不要的，给关键几条补 bind，改名 policy.yaml
```

### 4. 写第一条规则

最省事的路径是自然语言：

1. 面板里输入一句规则（例：“在工作区外删除文件必须先问我”）
2. 点“生成判据”，走 `ruleset_parse`：模型把这句话拆成 `bind`，同时给出**这句话实际会检查什么**（一条白话解释）
3. 判据可用就直接保存；不可用就手动选判据类型

当前支持 16 类判据：

`path-boundary` · `field-presence` · `count-threshold` · `turn-condition` · `sequence-order` · `requires` · `duration` · `metric` · `regex` · `never` · `per-turn-cap` · `wal` · `change-gate` · `bypass` · `explain-first` · `doc-refs`

**写规则时会实时给建议**（`ruleset_advice`）：

1. 判据能否在**开工前**求值（依赖“本轮结束后才算得出”的判据不能当闸门）
2. 豁免条件是否写明（不写，模型会自己找理由）
3. 阈值有没有来源（没来源的数字会漂）
4. 对象是否足够窄（“文件”太宽，“工作区外的路径”才可判）

保存前自动备份 `policy.yaml`，面板里可一键回滚。

### 5. 规则体检（看不见的问题先暴露）

`ruleset_hygiene` 会查：

1. 重复规则（同 id / 同文本）
2. 缺判据（只有提示、永不判定）
3. 规则过长、注入 token 成本
4. 判据覆盖率：按红线 / 硬约束 / 软规则分档统计

覆盖率不是越高越好：软规则本来就该只提示，压到 100% 反而说明你在自欺。

### 6. 跑一次审计

```text
ruleset_audit { window_hours: 720 }
```

报告包含：

1. 每条规则的状态、命中数 / 基数 / 比例
2. 逐条证据（seq 或文件路径）
3. 发现列表（可标记误报、已修、接受）
4. 与上一次基线比较的显著性判定（两比例 z 检验，避免小波动当回归）

### 7. 看面板

侧栏 **Ruleset** 面板提供：规则列表、编辑/新增、生成判据、体检、审计、趋势、发现处理、备份回滚。
面板与工具走同一套实现（`lib/service.js`），不会出现“面板说一套、工具做一套”。

### 8. 处理发现，而不是删掉它

每条发现都有生命周期：`open / fixed / accepted / false_positive / superseded`。
误报**不删除**，只改状态——这样下次基线对比还能看到它，不会被悄悄抹掉。

### 9. 基线对比

第一次审计后会把结果存为基线；以后每次审计与基线比较，给出“显著变差 / 显著变好 / 无显著差异 / 样本不足”。
样本不足时明确写 INCONCLUSIVE，不当成“没变差”。

### 10. 红线护栏（可选）

对红线类规则（删除、外发、凭据），插件可在 `tools/pre-execute` 阶段弹审批；拒绝时动作不执行。
护栏只覆盖红线，不做全面拦截——全面拦截属于宿主沙箱的职责。

### 11. 导出、备份、回滚、卸载

1. `ruleset_export`：导出事件 JSONL（可被外部审计脚本消费）
2. `.ruleset/backups/`：每次写 policy 前自动快照
3. 回滚：面板或路由 `restore`
4. 卸载：`dsh plugin remove dsh-ruleset`；插件从不改写 `AGENTS.md`，卸载后提示词原样恢复

---

## 功能明细

### 工具（6 个）

| 工具 | 作用 |
|---|---|
| `ruleset_audit` | 按窗口跑审计，出三值报告 + 证据 + 发现 |
| `ruleset_init` | 从 AGENTS.md 生成 policy 草稿（不覆盖正式文件） |
| `ruleset_parse` | 一句话 → 结构化判据（模型解析，失败回落到启发式） |
| `ruleset_advice` | 对一条规则给可执行性建议（开工前可求值、豁免、阈值来源、对象范围） |
| `ruleset_introspect` | 把规则拆成“规定什么 / 审计什么 / 对象 / 能否机械化” |
| `ruleset_playbook` | 输出使用手册（当前版本的操作顺序） |

### 路由（24 条）

`/api/dsh-ruleset/` 下：`report` `audit` `rules` `add-rule` `update-rule` `remove-rule` `parse` `suggest` `advise` `apply-advice` `hygiene` `dedupe` `baseline` `finding-status` `guard-log` `injected` `introspect` `judge` `export` `backups` `restore` `init` `set-tier` `predicates`。

---

## 效果（本机 2026-12-01 实测）

样本：29 个会话 / 587 轮 / 2,405 条命令 / 71 次写文件（窗口 720 小时），policy 25 条规则。

| 指标 | 值 |
|---|---|
| 判定分布 | pass 9 / violation 2 / warn 4 / stat 4 / unknown 6 |
| 判据覆盖率 | 0.92 |
| 模型复核占比 | 0.76（其余由机械判据判定） |
| 测试 | 20 条全通过 |

能稳定抓到的典型问题：工作区外删除无审批、规则写了但没有判据、规则重复、阈值没有来源。

---

## 预期

1. **第一次用**：能看到自己规则的覆盖率、哪几条永远 unknown、哪几条重复
2. **一周后**：基线对比开始有意义，能看到违规率变化而不是单日噪声
3. **不要期待**：它不会让你的 agent 变守规矩；它只让你看见有没有守

---

## 不足与已知限制

1. **口头确认不可见**：用户在对话里说“可以”，机械判据看不到，会记成“未确认”；护栏能补一部分，不能全补
2. **语义规则判不了**：态度类规则保持 unknown，这是设计，不是没做完
3. **模型复核未校准**：`ruleset_judge` 仅为参照，没有做一致性（kappa）校准，不要当裁决
4. **无热插拔**：改插件代码需要重启宿主
5. **历史文件干扰**：旧文件按 mtime 分层（legacy），只对新文件判定，但也意味着历史违规不会被翻旧账
6. **客户端 slot props 无法查询**：面板布局只能按已知 slot 契约写，宿主升级可能影响
7. **不宣称阻断**：除红线类护栏外，全部是检测层

---

## 设计原则

1. 一份 policy 驱动注入与判定，避免两套标准
2. 三值契约：unknown 不读作 pass；证据指不回就不给结论
3. 不拥有用户文件：`AGENTS.md` 只读；`policy.yaml` 只在显式操作时写，写前备份
4. 可插拔：注册走 effect，卸载后提示词原样恢复
5. 与 `AGENTS.md` 去重，避免同一句话注入两次

---

## 方法论文档与来源

1. 四层执行模型（拦截 / 退出闸门 / 事后检测 / 仅提示）与“可检测 ≠ 可阻断”来自 [agent-rule-enforcement](https://github.com/cengcengcai-creator/agent-rule-enforcement)，本插件只做检测层
2. 事件导出格式可被该仓库的 `audit_events.py` 直接消费
3. 本包由 **AI agent 开发**：在本机真实运行中迭代、按失败纠正，不是人工手写的提示模板

## 社区收录

1. [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)（security 分类，已合并）
2. [kejixiaoliang/awesome-dsh-plugins](https://github.com/kejixiaoliang/awesome-dsh-plugins/pull/223)（PR 待审）


## 审批与声明（0.3.7）

- **declare-first 是过程纪律**：未命中 `planPattern` 的首次非豁免工具调用返回 `deny`，模型补声明后重试即可，不弹人工审批
- **策略参数来自 policy**：`enforce: deny | remind | off`、`maxExemptCalls`、`planPattern`、`exemptTools`、`exemptWords` 全部在 bind 中声明
- **审批只看风险动作**：只有 policy 中带 `requireApproval` 的模式会触发 `ask`，reason 带脱敏后的命令摘要
- **审计同口径**：read/工具豁免、声明匹配、审批记录按同一套 policy 字段判定；聊天里的“推吧/同意”不再替代 DSH 审批记录
- **红线硬阻止**：`enforce: deny` 的凭据/隐私等绝对禁止规则直接阻止，不回显命令，也不进入人工审批

## AGENTS.md 管理与审计增强（0.3.5）

- **AGENTS.md 列**：面板右侧独立列显示章节卡片，可展开看全文；写明「宿主注入 · user 消息」；显示字节数与注入上限 `maxBytes`，超限警告
- **托管段编辑**：只读写 `<!-- dsh-ruleset:begin --> … <!-- dsh-ruleset:end -->` 之间的内容，写前自动备份到 `.ruleset/backups/agents-*.md`
- **AGENTS 体检**：死指针、超长行、可机检句子建议（建议搬进 policy，不自动搬）
- **跨源冲突（模型）**：点击「检查与 policy 冲突（模型）」由模型判断 AGENTS 与 policy 是否有直接矛盾
- **未覆盖状态**：有机械判据但分母为 0 时显示 `unswept`（未覆盖），不再显示成通过
- **审计清单**：规则卡片保留点击展开；「查看审计清单」打开独立弹窗，用通俗语言展示，原始命令收在折叠区
- **模型复核校准**：累积复核结果计算历史一致性（非 kappa、非准确率）
- **门禁 CLI**：`node scripts/audit.mjs --fail-on=violation`（退出码 0/1，unknown 默认不计失败）
- **冒烟脚本**：`node scripts/smoke.mjs`（Node 版本、模块加载、规则源、状态文件）
- **空态引导**：没有 policy.yaml 时面板提供「用示例模板开始」
- **宿主 API 收口**：`lib/compat.js` 集中 section/tool/route/event 调用
