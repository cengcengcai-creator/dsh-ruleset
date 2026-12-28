import test from 'node:test'
import assert from 'node:assert/strict'
import { PREDICATES } from '../lib/predicates.js'

test('declare-first 审计与守卫同口径：只读不计、前2次动手豁免、planPattern 匹配', () => {
  const mk = (calls, extra = {}) => ({ session: 's', seq: 1, startTime: 1000, user: '', calls: calls.map((name, i) => ({ name, at: 1000 + i, seq: i + 1 })), writes: [], ...extra })
  const facts = {
    turns: [
      mk(['bash', 'bash', 'bash']),
      mk(['bash', 'bash']),
      mk(['bash', 'bash', 'bash'], { preCallText: '计划：先查再改' }),
      mk(['read', 'grep', 'glob']),
    ],
    commands: [], fileWrites: [],
  }
  const r = PREDICATES['declare-first'](facts, { maxExemptCalls: 2, planPattern: '计划|步骤' })
  assert.equal(r.hits, 1)
})
