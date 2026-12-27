import { onToolEvent } from './compat.js'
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

  // declare-first / explain-first：开工前未声明就先转审批（不直接阻断）
  let demandDeclare = false
  try {
    const rules = resolveRuleSource('').policy?.rules || []
    demandDeclare = rules.some((r) => {
      const bs = Array.isArray(r.observe?.binds) ? r.observe.binds : (r.observe?.bind ? [r.observe.bind] : [])
      return bs.some((b) => b && (b.type === 'declare-first' || b.type === 'explain-first'))
    })
  } catch { /* ignore */ }
  const turns = new Map()
  const sidOf = (session, exec) => {
    const a = exec?.agent
    return String(session?.id || session?.sessionId || a?.sessionId || a?.session?.id || a?.id || exec?.sessionId || '')
  }
  const stateOf = (sid) => {
    let st = turns.get(sid)
    if (!st) { st = { said: false, asked: false, calls: 0 }; turns.set(sid, st) }
    return st
  }
  const onEvent = (session, event) => {
    try {
      const sid = sidOf(session)
      const type = event?.type
      if (type === 'turn/start') { turns.set(sid, { said: false, asked: false, calls: 0 }); return }
      const st = stateOf(sid)
      if (type === 'assistant/message') {
        const hasText = (event?.data?.content || event?.content || []).some?.((c) => c?.type === 'text' && String(c.text || '').trim())
        if (!st.calls && hasText) st.said = true
      } else if (type === 'tool/call') st.calls += 1
    } catch { /* ignore */ }
  }
  const handler2 = async (exec, next) => {
    try {
      if (demandDeclare) {
        const sid = sidOf(null, exec)
        const st = sid ? turns.get(sid) : null
        if (st && !st.said && !st.asked) {
          st.asked = true
          logHit('DECLARE-FIRST', exec?.name || 'tool')
          return {
            kind: 'ask',
            reason: 'ruleset：开工前没有先说明计划（declare-first），需要你确认后继续',
            displayReason: {
              en: 'ruleset declare-first: the agent has not stated a plan before the first tool call; approve to continue.',
              zh: 'ruleset：开工前未声明计划（declare-first），确认后继续',
            },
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
