#!/usr/bin/env node
/**
 * CLI 门禁：跑一次审计，按 --fail-on 的状态返回退出码（0=无命中，1=有命中）。
 * 用法：
 *   node scripts/audit.mjs
 *   node scripts/audit.mjs --fail-on=violation,warn --window-hours=24
 *   node scripts/audit.mjs --json
 * unknown 默认不计失败；需要把它算失败可显式写 --fail-on=violation,unknown。
 */
import { runAudit } from '../lib/run.js'

const args = process.argv.slice(2)
const getArg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : '' }
const failOnArg = (getArg('--fail-on') || 'violation').split(',').map((s) => s.trim()).filter(Boolean)
const windowHours = Number(getArg('--window-hours') || getArg('--window_hours')) || 720
const asJson = args.includes('--json')

const { payload, text } = runAudit({ windowHours })
const failOn = new Set(failOnArg)
const failed = (payload.rows || []).filter((r) => failOn.has(r.status))
if (asJson) {
  console.log(JSON.stringify({ failed: failed.map((r) => ({ id: r.id, status: r.status, hits: r.hits, base: r.base })), summary: payload.summary, introspection: payload.introspection, failOn: failOnArg }, null, 2))
} else {
  console.log(text)
  console.log(`\n门禁：fail-on=${failOnArg.join(',')} → ${failed.length ? `${failed.length} 条命中，退出码 1` : '无命中，退出码 0'}`)
}
process.exit(failed.length ? 1 : 0)
