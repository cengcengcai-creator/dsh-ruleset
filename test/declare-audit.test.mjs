import test from 'node:test'
import assert from 'node:assert/strict'
import { PREDICATES } from '../lib/predicates.js'

const mk = (calls, extra = {}) => ({
  session: 's', seq: 1, startTime: 1000, user: '',
  calls: calls.map((name, i) => ({ name, at: 1000 + i, seq: i + 1 })),
  writes: [], ...extra,
})
const cfg = {
  enforce: 'deny',
  maxExemptCalls: 0,
  planPattern: '计划|步骤',
  exemptTools: ['read', 'grep', 'glob'],
  exemptWords: ['直接做', '不用声明'],
}

test('declare-first 审计与守卫同口径：policy 里的只读清单、豁免词、planPattern', () => {
  const facts = {
    turns: [
      mk(['bash']),
      mk(['bash'], { preCallText: '计划：先查再改' }),
      mk(['read', 'grep', 'glob']),
      mk(['bash'], { user: '直接做，不用声明' }),
    ],
    commands: [], fileWrites: [],
  }
  const r = PREDICATES['declare-first'](facts, cfg)
  assert.equal(r.hits, 1)
  assert.equal(r.base, 2)
  assert.match(r.detail, /1 轮按豁免放行/)
})

test('maxExemptCalls 由 policy 决定；默认没有宽限次数', () => {
  const three = { turns: [mk(['bash', 'bash', 'bash'])], commands: [], fileWrites: [] }
  const two = { turns: [mk(['bash', 'bash'])], commands: [], fileWrites: [] }
  assert.equal(PREDICATES['declare-first'](three, cfg).hits, 1)
  assert.equal(PREDICATES['declare-first'](two, { ...cfg, maxExemptCalls: 2 }).hits, 0)
  assert.equal(PREDICATES['declare-first'](three, { ...cfg, maxExemptCalls: 2 }).hits, 1)
})

test('未配置 exemptTools 时 read 也计入，不硬编码只读清单', () => {
  const facts = { turns: [mk(['read'])], commands: [], fileWrites: [] }
  const r = PREDICATES['declare-first'](facts, { ...cfg, exemptTools: [] })
  assert.equal(r.hits, 1)
  assert.equal(r.base, 1)
})

test('enforce=off 不做判定；remind 仍按同口径识别', () => {
  const facts = { turns: [mk(['bash'])], commands: [], fileWrites: [] }
  assert.equal(PREDICATES['declare-first'](facts, { ...cfg, enforce: 'off' }).status, 'unknown')
  assert.equal(PREDICATES['declare-first'](facts, { ...cfg, enforce: 'remind' }).hits, 1)
})
