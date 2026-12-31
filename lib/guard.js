import { onToolEvent } from './compat.js'
import { resolveRuleSource } from './source.js'
import fs from 'node:fs'
import path from 'node:path'

function logHit(pattern, detail) {
  try {
    const dir = path.join(process.env.HOME || '', '.dsh', 'workspace', '.ruleset')
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(path.join(dir, 'guard.log'), `${new Date().toISOString()}\t${pattern}\t${String(detail).slice(0, 400)}\n`)
  } catch { /* 日志失败不影响拦截 */ }
}

/** 命令/提示中的凭据一律脱敏，审批摘要和日志都不回显。 */
function redact(text) {
  return String(text || '')
    .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{20,}\b/g, '[已脱敏]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[已脱敏]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[已脱敏]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[已脱敏]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[已脱敏]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[已脱敏]')
    .replace(/\b((?:password|passwd|token|secret|api[_-]?key)\s*[=:]\s*)\S+/gi, '$1[已脱敏]')
}

function snippet(text, max = 300) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim()
  const safe = redact(raw)
  return safe.length > max ? `${safe.slice(0, max)}…（已截断）` : safe
}

function quoteAt(cmd, upto) {
  let quote = null
  for (let i = 0; i < upto; i += 1) {
    const ch = cmd[i]
    if (ch === '\\') { i += 1; continue }
    if (ch === '"' || ch === "'") {
      if (quote === ch) quote = null
      else if (!quote) quote = ch
    }
  }
  return quote
}

/** 只跳过完全落在引号内的字样；跨出引号的真实命令（如 npm-cli.js" publish）仍匹配。 */
function inString(cmd, start, end) {
  if (!quoteAt(cmd, start)) return false
  if (/["']/.test(cmd.slice(start, end))) return false
  return Boolean(quoteAt(cmd, end))
}

const compileRe = (src, flags = 'm') => {
  if (!src) return null
  try { return new RegExp(String(src), flags) } catch { return null }
}

function onlyLocalUrl(cmd) {
  return /https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])/i.test(cmd)
    && !/https?:\/\/(?!127\.0\.0\.1|localhost|\[::1\])/i.test(cmd)
}

function configFromPolicy(policy) {
  const riskRx = []
  const denyRx = []
  let declareCfg = null
  const rules = Array.isArray(policy?.rules) ? policy.rules : []
  const patternsOf = (b) => [
    ...(b.pattern ? [b.pattern] : []),
    ...(Array.isArray(b.patterns) ? b.patterns : []),
  ]
  const chooseDeclare = (cand) => {
    if (!declareCfg || (declareCfg.enforce === 'off' && cand.enforce !== 'off')) declareCfg = cand
  }
  for (const r of rules) {
    const binds = Array.isArray(r.observe?.binds) ? r.observe.binds : (r.observe?.bind ? [r.observe.bind] : [])
    for (const b of binds) {
      if (!b || typeof b !== 'object') continue
      if (b.enforce === 'deny' && b.type !== 'declare-first' && b.type !== 'explain-first') {
        for (const p of patternsOf(b)) {
          const re = compileRe(p, 'm')
          if (re) denyRx.push({ re, rule: r })
        }
      }
      if (b.requireApproval) {
        for (const p of patternsOf(b)) {
          const re = compileRe(p, 'm')
          if (re) riskRx.push({ re, rule: r, excludeLocalUrl: b.excludeLocalUrl === true })
        }
      }
      if (b.type === 'declare-first' || b.type === 'explain-first') {
        const enforce = ['deny', 'remind', 'off'].includes(String(b.enforce)) ? String(b.enforce) : 'off'
        const max = Number(b.maxExemptCalls)
        chooseDeclare({
          ruleId: r.id || '',
          enforce,
          maxExemptCalls: Number.isFinite(max) && max >= 0 ? Math.floor(max) : 0,
          planRe: compileRe(b.planPattern, 'm'),
          exemptTools: new Set(Array.isArray(b.exemptTools) ? b.exemptTools.map(String) : []),
          exemptWords: (Array.isArray(b.exemptWords) ? b.exemptWords : []).map(String).filter(Boolean).map((s) => s.toLowerCase()),
        })
      }
    }
  }
  return { riskRx, denyRx, declareCfg }
}

const seenContexts = new WeakSet()

export function registerGuard(ctx, cfg = {}) {
  const enabled = cfg.guardEnabled !== false
  if (!enabled) return () => {}

  const currentConfig = () => {
    try { return configFromPolicy(resolveRuleSource('').policy) } catch { return { riskRx: [], declareCfg: null } }
  }
  const turns = new Map()
  const pendingExempt = new Map()

  const sidOf = (session, exec) => {
    const a = exec?.agent
    return String(session?.id || session?.sessionId || a?.sessionId || a?.session?.id || a?.id || exec?.sessionId || '')
  }
  const textOf = (event) => {
    const content = event?.data?.message?.content ?? event?.data?.content ?? event?.content ?? []
    if (typeof content === 'string') return content
    if (!Array.isArray(content)) return ''
    return content.filter((c) => c?.type === 'text').map((c) => c.text || '').join(' ')
  }
  const stateOf = (sid) => {
    let st = turns.get(sid)
    if (!st) {
      st = { saidPlan: false, calls: 0, userExempt: false, reminded: false }
      turns.set(sid, st)
    }
    return st
  }

  // 风险审批：只处理 policy 中 requireApproval 的绑定；reason 必须带动作摘要。
  const handler = async (exec, next) => {
    try {
      if (exec?.name !== 'bash') return next()
      const cmd = String(exec?.arguments?.command || exec?.args?.command || '')
      if (!cmd) return next()
      const cfg = currentConfig()
      for (const { re, rule } of cfg.denyRx) {
        if (!re.test(cmd)) continue
        const title = rule.title || rule.id
        logHit(`deny:${rule.id}`, title)
        return {
          kind: 'deny',
          reason: `ruleset 红线（${title}）：命令命中绝对禁止规则，已阻止执行（命令内容不回显）。`,
        }
      }
      for (const { re, rule, excludeLocalUrl } of cfg.riskRx) {
        const m = re.exec(cmd)
        if (!m || inString(cmd, m.index, m.index + m[0].length)) continue
        if (excludeLocalUrl && onlyLocalUrl(cmd)) continue
        const summary = snippet(cmd)
        logHit(`policy:${rule.id}`, summary)
        const title = rule.title || rule.id
        return {
          kind: 'ask',
          reason: `ruleset 审批（${title}）：将执行命令：${summary}`,
          displayReason: {
            en: `ruleset approval (${title}): command to run: ${summary}`,
            zh: `ruleset 审批（${title}）：将执行命令：${summary}`,
          },
        }
      }
    } catch { /* 守卫异常不阻断 */ }
    return next()
  }

  // declare-first / explain-first：过程纪律，只返回 deny 提示模型先补声明，不进人工审批。
  const declare = async (exec, next) => {
    try {
      const declareCfg = currentConfig().declareCfg
      if (!declareCfg || declareCfg.enforce === 'off') return handler(exec, next)
      const name = String(exec?.name || '')
      if (declareCfg.exemptTools.has(name)) return handler(exec, next)
      const sid = sidOf(null, exec)
      const st = sid ? turns.get(sid) : null
      if (st && !st.saidPlan && !st.userExempt) {
        st.calls += 1
        if (st.calls > declareCfg.maxExemptCalls) {
          if (declareCfg.enforce === 'deny') {
            logHit('DECLARE-FIRST', `${name}（未声明）`)
            return {
              kind: 'deny',
              reason: 'ruleset：开工前还没有说明计划（declare-first）。请先用一条消息说明计划或步骤，然后再重试这个工具调用（不需要用户审批）。',
            }
          }
          if (declareCfg.enforce === 'remind' && !st.reminded) {
            st.reminded = true
            logHit('DECLARE-FIRST-REMIND', `${name}（未声明，仅提醒）`)
          }
        }
      }
    } catch { /* 守卫异常不阻断 */ }
    return handler(exec, next)
  }

  const onEvent = (session, event) => {
    try {
      const sid = sidOf(session)
      if (!sid) return
      const type = event?.type
      const declareCfg = currentConfig().declareCfg
      if (type === 'user/message') {
        const txt = textOf(event).toLowerCase()
        const ex = declareCfg && txt ? declareCfg.exemptWords.some((w) => txt.includes(w)) : false
        pendingExempt.set(sid, ex)
        const st = turns.get(sid)
        if (st) st.userExempt = ex
        return
      }
      if (type === 'turn/start') {
        turns.set(sid, {
          saidPlan: false,
          calls: 0,
          userExempt: pendingExempt.get(sid) === true,
          reminded: false,
        })
        pendingExempt.delete(sid)
        return
      }
      if (type === 'assistant/message') {
        const st = stateOf(sid)
        if (declareCfg?.planRe) {
          const txt = textOf(event)
          if (txt && declareCfg.planRe.test(txt)) st.saidPlan = true
        }
      }
    } catch { /* ignore */ }
  }

  try {
    if (seenContexts.has(ctx)) return () => {}
    seenContexts.add(ctx)
    logHit('REGISTERED', 'policy-driven')
    let d2 = () => {}
    try { d2 = ctx.on('session/event', onEvent) } catch { /* ignore */ }
    const d1 = onToolEvent(ctx, 'tools/pre-execute', declare)
    return () => { try { d1?.() } catch {} ; try { d2?.() } catch {} }
  } catch {
    return () => {}
  }
}
