/** 跨源冲突检测（模型）：判断 AGENTS.md 与 policy.yaml 是否有直接冲突的要求。 */
const SYSTEM = [
  '你是规则冲突检测员。给你一组 policy 规则和一段 AGENTS.md 内容，找出其中直接矛盾的地方（例如一方要求必须做、另一方禁止做）。',
  '只输出 JSON：{"conflicts":[{"ruleId":"<policy规则id>","quote":"<AGENTS 中的原文片段，<=120字>","reason":"<=60字"}]}',
  '没有冲突就输出 {"conflicts":[]}。不要臆测，只报告有文本证据的冲突。',
].join('\n')

async function call(context, prompt, timeoutMs = 25000) {
  const llm = context?.get?.('llm')
  if (!llm) return { error: 'llm 不可用' }
  let provider, model
  try {
    const providers = llm.listProviders() || []
    provider = providers[0]?.provider || providers[0]?.id || providers[0]?.name
    const models = await llm.listModels(provider)
    model = models?.[0]?.id || models?.[0]?.model
  } catch (e) { return { error: 'discover: ' + (e?.message || e) } }
  if (!provider || !model) return { error: 'no provider/model' }
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const prepared = await llm.prepareCall({ provider, model, maxTokens: 600, reasoningEffort: 'off' }, ac.signal)
    let text = ''
    for await (const c of prepared.stream({ ...prepared.config, system: SYSTEM, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }], signal: ac.signal })) {
      if (c?.type === 'finish') break
      if (typeof c?.text === 'string') text += c.text
      else if (typeof c?.delta === 'string') text += c.delta
    }
    const m = text.match(/\{[\s\S]*\}/)
    if (!m) return { error: '模型未返回 JSON' }
    return JSON.parse(m[0])
  } catch (e) { return { error: e?.message || String(e) } } finally { clearTimeout(timer) }
}

export async function detectConflicts(context, policy, agentsText) {
  const rules = policy?.rules || []
  const agents = String(agentsText || '').trim()
  if (!rules.length) return { conflicts: [], skipped: '没有 policy 规则' }
  if (!agents) return { conflicts: [], skipped: '没有 AGENTS 内容' }
  const list = rules.slice(0, 30).map((r) => ({ id: r.id, title: r.title || '', text: String(r.text || '').slice(0, 300) }))
  const prompt = `policy 规则（JSON）：\n${JSON.stringify(list, null, 1)}\n\nAGENTS.md 内容（截断到 5000 字）：\n${agents.slice(0, 5000)}`
  const out = await call(context, prompt)
  if (out?.error) return { conflicts: [], error: out.error, checkedRules: rules.length }
  const conflicts = Array.isArray(out?.conflicts) ? out.conflicts.slice(0, 20).map((c) => ({
    ruleId: String(c?.ruleId || ''), quote: String(c?.quote || '').slice(0, 200), reason: String(c?.reason || '').slice(0, 200),
  })) : []
  return { conflicts, checkedRules: rules.length, at: new Date().toISOString(), by: 'model' }
}
