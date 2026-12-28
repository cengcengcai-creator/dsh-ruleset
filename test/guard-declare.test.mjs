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
fs.writeFileSync(path.join(ws, 'policy.yaml'), 'version: 1\nrules:\n  - id: declare-first\n    kind: protocol\n    title: 先声明\n    text: 动手前先声明\n    observe:\n      bind:\n        type: declare-first\n        maxExemptCalls: 2\n        planPattern: 计划|步骤\n')

const { registerGuard } = await import('../lib/guard.js')

function harness() {
  const handlers = {}
  const ctx = { on: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); return () => {} } }
  registerGuard(ctx, {})
  const pre = handlers['tools/pre-execute'][0]
  const emit = (ev, ...args) => (handlers[ev] || []).forEach((fn) => fn(...args))
  return { pre, emit }
}
const tool = (name) => ({ name, arguments: { command: 'x' }, agent: { sessionId: 's1' } })
const allow = async () => ({ kind: 'allow' })

test('只读工具不计不审批；前 2 次动手豁免；第 3 次转审批', async () => {
  const { pre, emit } = harness()
  emit('session/event', { id: 's1' }, { type: 'turn/start' })
  assert.equal((await pre(tool('read'), allow)).kind, 'allow')
  assert.equal((await pre(tool('bash'), allow)).kind, 'allow')
  assert.equal((await pre(tool('bash'), allow)).kind, 'allow')
  const d3 = await pre(tool('bash'), allow)
  assert.equal(d3.kind, 'ask')
})

test('匹配 planPattern 的文本视为已声明', async () => {
  const { pre, emit } = harness()
  emit('session/event', { id: 's1' }, { type: 'turn/start' })
  emit('session/event', { id: 's1' }, { type: 'assistant/message', data: { content: [{ type: 'text', text: '计划：先看目录再改' }] } })
  for (let i = 0; i < 3; i += 1) assert.equal((await pre(tool('bash'), allow)).kind, 'allow')
})

test('用户显式豁免：直接做', async () => {
  const { pre, emit } = harness()
  emit('session/event', { id: 's1' }, { type: 'user/message', data: { content: [{ type: 'text', text: '直接做，不用声明' }] } })
  emit('session/event', { id: 's1' }, { type: 'turn/start' })
  for (let i = 0; i < 3; i += 1) assert.equal((await pre(tool('bash'), allow)).kind, 'allow')
})
