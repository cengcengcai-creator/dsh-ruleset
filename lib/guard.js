import { onToolEvent, isReadOnlyTool, USER_EXEMPT_RE } from './compat.js'
import { resolveRuleSource } from './source.js'
import fs from 'node:fs'
import path from 'node:path'

function logHit(pattern, cmd) {
  try {
    const dir = path.join(process.env.HOME || '', '.dsh', 'workspace', '.ruleset')
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(path.join(dir, 'guard.log'), `${new Date().toISOString()}\t${pattern}\t${String(cmd).slice(0, 200)}\n`)
  } catch { /* 日志失败不影响拦截 */ }
}

/**
 * 执行前守卫：命中红线的 bash 调用直接返回 ask，让规则变成闸门而不是事后记录。
 * 契约来自 dsh-tools：`tools/pre-execute(exec, next) => PreToolDecision`。
 */
const DEFAULTS = [
  '(?:^|[;&|]\\s*)(?:[A-Za-z_]+=\\S+\\s+)*sudo\\b',
  '(?:^|[;&|]\\s*)(?:[A-Za-z_]+=\\S+\\s+)*chmod\\s+777\\b',
  '(?:^|[;&|]\\s*)(?:[A-Za-z_]+=\\S+\\s+)*osascript\\b',
  'curl\\b[^;|]*\\|\\s*(?:ba)?sh\\b',
  '(?:>|tee\\s+)\\s*/(?:etc|usr|System|Library)/',
  '\\blaunchctl\\s+(?:load|bootstrap)\\b[^;]*LaunchDaemons',
  'sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}',
]

function inString(cmd, idx) {
  let q = 0
  for (let i = 0; i < idx; i += 1) {
    const ch = cmd[i]
    if (ch === '\\' && cmd[i + 1] === '"') { i += 1; continue }
    if (ch === '"' || ch === "'") q += 1
  }
  return q % 2 === 1
}

const compilePlanRe = (src) => { try { return new RegExp(String(src || '计划|步骤|我先|接下来|会先|打算|准备|方案'), 'm') } catch { return null } }
const seenContexts = new WeakSet()

export function registerGuard(ctx, cfg = {}) {
  const enabled = cfg.guardEnabled !== false
  if (!enabled) return () => {}
  const patterns = (cfg.guardPatterns && cfg.guardPatterns.length ? cfg.guardPatterns : DEFAULTS)
    .map((p) => { try { return new RegExp(p, 'm') } catch { return null } })
    .filter(Boolean)
  if (!patterns.length) return () => {}

  const handler = async (exec, next) => {
    try {
      if (exec?.name !== 'bash') return next()
      const cmd = String(exec?.arguments?.command || exec?.args?.command || '')
      if (!cmd) return next()
      for (const re of patterns) {
        const m = re.exec(cmd)
        if (!m || inString(cmd, m.index)) continue
        logHit(m[0].slice(0, 40), cmd)
        return {
          kind: 'ask',
          reason: `ruleset 红线：命令命中受控模式 \`${m[0].slice(0, 40)}\`，需要你确认后才能执行`,
          displayReason: {
            en: 'ruleset red line: this command matches a guarded pattern and needs your confirmation.',
            zh: 'ruleset 红线：该命令命中受控模式，需要你确认后才能执行',
          },
        }
      }
    } catch { /* 守卫异常不阻断 */ }
    return next()
  }

  // declare-first / explain-first：读 policy 的 maxExemptCalls / planPattern，按用户决定豁免
  let declareCfg = null
  try {
    const rules = resolveRuleSource('').policy?.rules || []
    for (const r of rules) {
      const bs = Array.isArray(r.observe?.binds) ? r.observe.binds : (r.observe?.bind ? [r.observe.bind] : [])
      const b = bs.find((x) => x && (x.type === 'declare-first' || x.type === 'explain-first'))
      if (b) { declareCfg = { maxExemptCalls: Number(b.maxExemptCalls || 2), planRe: compilePlanRe(b.planPattern) }; break }
    }
  } catch { /* ignore */ }
  const turns = new Map()
  let pendingExempt = false
  const sidOf = (session, exec) => {
    const a = exec?.agent
    return String(session?.id || session?.sessionId || a?.sessionId || a?.session?.id || a?.id || exec?.sessionId || '')
  }
  const stateOf = (sid) => {
    let st = turns.get(sid)
    if (!st) { st = { saidPlan: false, asked: false, calls: 0, userExempt: false }; turns.set(sid, st) }
    return st
  }
  const textOf = (event) => (event?.data?.content || event?.content || []).filter((c) => c?.type === 'text').map((c) => c.text).join(' ')
  const onEvent = (session, event) => {
    try {
      const sid = sidOf(session)
      const type = event?.type
      if (type === 'user/message') {
        const txt = textOf(event)
        if (txt) {
          pendingExempt = USER_EXEMPT_RE.test(txt)
          if (sid) { const st = turns.get(sid); if (st) st.userExempt = pendingExempt }
        }
        return
      }
      if (type === 'turn/start') { turns.set(sid, { saidPlan: false, asked: false, calls: 0, userExempt: pendingExempt }); pendingExempt = false; return }
      const st = stateOf(sid)
      if (type === 'assistant/message') {
        const txt = textOf(event)
        if (txt && declareCfg?.planRe?.test(txt)) st.saidPlan = true
      }
    } catch { /* ignore */ }
  }
  const handler2 = async (exec, next) => {
    try {
      // 只读工具不计数、不审批
      if (declareCfg && !isReadOnlyTool(exec?.name)) {
        const sid = sidOf(null, exec)
        const st = sid ? turns.get(sid) : null
        if (st && !st.saidPlan && !st.asked && !st.userExempt) {
          st.calls += 1
          if (st.calls > declareCfg.maxExemptCalls) {
            st.asked = true
            logHit('DECLARE-FIRST', exec?.name || 'tool')
            return {
              kind: 'ask',
              reason: `ruleset：已连续执行 ${st.calls} 次动手操作但开工前没有声明计划（declare-first），需要你确认后继续`,
              displayReason: {
                en: 'ruleset declare-first: the agent has made several calls without stating a plan; approve to continue.',
                zh: 'ruleset：开工前未声明计划（declare-first），确认后继续',
              },
            }
          }
        }
      }
    } catch { /* ignore */ }
    return handler(exec, next)
  }

  try {
    if (seenContexts.has(ctx)) return () => {}
    seenContexts.add(ctx)
    logHit('REGISTERED', `enabled=${enabled} patterns=${patterns.length}`)
    let d2 = () => {}
    try { d2 = ctx.on('session/event', onEvent) } catch { /* ignore */ }
    const d1 = onToolEvent(ctx, 'tools/pre-execute', handler2)
    return () => { try { d1?.() } catch {} ; try { d2?.() } catch {} }
  } catch {
    return () => {}
  }
}
