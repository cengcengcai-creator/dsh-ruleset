import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-declare-'))
process.env.HOME = dir
process.env.DSH_HOME = path.join(dir, '.dsh')
const ws = path.join(dir, '.dsh', 'workspace')
fs.mkdirSync(ws, { recursive: true })
fs.writeFileSync(path.join(ws, 'policy.yaml'), 'version: 1\nrules:\n  - id: declare-first\n    kind: protocol\n    title: 先声明\n    text: 动手前先声明\n    observe:\n      bind:\n        type: declare-first\n')

const { registerGuard } = await import('../lib/guard.js')

test('未声明就调工具 → ask；声明后放行', async () => {
  const handlers = {}
  const ctx = { on: (ev, fn) => { handlers[ev] = fn; return () => {} } }
  registerGuard(ctx, {})
  const pre = handlers['tools/pre-execute']
  assert.ok(pre)
  handlers['session/event']({ id: 's1' }, { type: 'turn/start' })
  const d1 = await pre({ name: 'bash', arguments: { command: 'ls' }, agent: { sessionId: 's1' } }, async () => ({ kind: 'allow' }))
  assert.equal(d1.kind, 'ask')
  handlers['session/event']({ id: 's1' }, { type: 'turn/start' })
  handlers['session/event']({ id: 's1' }, { type: 'assistant/message', data: { content: [{ type: 'text', text: '计划：先看目录' }] } })
  const d2 = await pre({ name: 'bash', arguments: { command: 'ls' }, agent: { sessionId: 's1' } }, async () => ({ kind: 'allow' }))
  assert.equal(d2.kind, 'allow')
})
