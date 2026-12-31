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
const policyFile = path.join(ws, 'policy.yaml')

const bind = (extra = '') => `        type: declare-first
        enforce: deny
        maxExemptCalls: 0
        planPattern: 计划|步骤
        exemptTools:
          - read
          - grep
        exemptWords:
          - 直接做
          - 不用声明
${extra}`

const writePolicy = (body) => fs.writeFileSync(policyFile, body)
const policy = (b) => `version: 1
rules:
  - id: long-task-declaration
    kind: protocol
    title: 先声明
    text: 动手前先声明
    observe:
      metric: m
      bind:
${b}`

const { registerGuard } = await import('../lib/guard.js')

function harness(p = policy(bind())) {
  writePolicy(p)
  const handlers = {}
  const ctx = { on: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); return () => {} } }
  registerGuard(ctx, {})
  const pre = handlers['tools/pre-execute'][0]
  const emit = (ev, ...args) => (handlers[ev] || []).forEach((fn) => fn(...args))
  return { pre, emit }
}
const tool = (name) => ({ name, arguments: { command: 'x' }, agent: { sessionId: 's1' } })
const allow = async () => ({ kind: 'allow' })

test('只读工具按 policy 豁免；首次动手未声明直接 deny，补计划后放行', async () => {
  const { pre, emit } = harness()
  emit('session/event', { id: 's1' }, { type: 'turn/start' })
  assert.equal((await pre(tool('read'), allow)).kind, 'allow')
  assert.equal((await pre(tool('grep'), allow)).kind, 'allow')
  const denied = await pre(tool('bash'), allow)
  assert.equal(denied.kind, 'deny')
  assert.match(denied.reason, /计划/)
  emit('session/event', { id: 's1' }, { type: 'assistant/message', data: { content: [{ type: 'text', text: '计划：先查再改' }] } })
  assert.equal((await pre(tool('bash'), allow)).kind, 'allow')
})

test('真实 DSH v4 事件：从 data.message.content 读取 text 块作为计划', async () => {
  const { pre, emit } = harness()
  emit('session/event', { id: 's1' }, { type: 'turn/start' })
  emit('session/event', { id: 's1' }, {
    type: 'assistant/message',
    data: {
      turn: 1, step: 1, stream: [],
      message: { role: 'assistant', content: [
        { type: 'reasoning', text: '内部推理不应算声明' },
        { type: 'text', text: '计划：先看目录再改' },
      ] },
    },
  })
  assert.equal((await pre(tool('bash'), allow)).kind, 'allow')
})

test('只有 reasoning 没有 text 的计划不算声明', async () => {
  const { pre, emit } = harness()
  emit('session/event', { id: 's1' }, { type: 'turn/start' })
  emit('session/event', { id: 's1' }, {
    type: 'assistant/message',
    data: { message: { role: 'assistant', content: [{ type: 'reasoning', text: '计划：先看目录再改' }] } },
  })
  assert.equal((await pre(tool('bash'), allow)).kind, 'deny')
})

test('maxExemptCalls 由 policy 决定：设为 2 时第三次才 deny', async () => {
  const b = bind().replace('maxExemptCalls: 0', 'maxExemptCalls: 2')
  const { pre, emit } = harness(policy(b))
  emit('session/event', { id: 's1' }, { type: 'turn/start' })
  assert.equal((await pre(tool('bash'), allow)).kind, 'allow')
  assert.equal((await pre(tool('bash'), allow)).kind, 'allow')
  assert.equal((await pre(tool('bash'), allow)).kind, 'deny')
})

test('用户显式豁免词来自 policy；新用户指令重置', async () => {
  const { pre, emit } = harness()
  emit('session/event', { id: 's1' }, { type: 'user/message', data: { content: [{ type: 'text', text: '直接做，不用声明' }] } })
  emit('session/event', { id: 's1' }, { type: 'turn/start' })
  assert.equal((await pre(tool('bash'), allow)).kind, 'allow')
  emit('session/event', { id: 's1' }, { type: 'user/message', data: { content: [{ type: 'text', text: '继续帮我改' }] } })
  emit('session/event', { id: 's1' }, { type: 'turn/start' })
  assert.equal((await pre(tool('bash'), allow)).kind, 'deny')
})

test('enforce: remind 只记录不阻断，off 完全不检查', async () => {
  const remind = harness(policy(bind().replace('enforce: deny', 'enforce: remind')))
  remind.emit('session/event', { id: 's1' }, { type: 'turn/start' })
  assert.equal((await remind.pre(tool('bash'), allow)).kind, 'allow')

  const off = harness(policy(bind().replace('enforce: deny', 'enforce: off')))
  off.emit('session/event', { id: 's1' }, { type: 'turn/start' })
  assert.equal((await off.pre(tool('bash'), allow)).kind, 'allow')
})

test('没有硬编码只读清单：未列出 read 时 read 也受声明检查', async () => {
  const noExempt = `        type: declare-first
        enforce: deny
        maxExemptCalls: 0
        planPattern: 计划|步骤`
  const { pre, emit } = harness(policy(noExempt))
  emit('session/event', { id: 's1' }, { type: 'turn/start' })
  const d = await pre(tool('read'), allow)
  assert.equal(d.kind, 'deny')
})

test('policy 没有 declare-first 时不拦截', async () => {
  const { pre, emit } = harness(`version: 1
rules:
  - id: semantic
    kind: constraint
    title: t
    text: x`)
  emit('session/event', { id: 's1' }, { type: 'turn/start' })
  assert.equal((await pre(tool('bash'), allow)).kind, 'allow')
})
