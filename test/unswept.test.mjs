import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluate } from '../lib/report.js'

test('分母为 0 的机械规则返回 unswept', () => {
  const rows = evaluate({ rules: [{ id: 'r', title: 't', kind: 'constraint', observe: { bind: { type: 'regex', pattern: 'x', sources: ['fileWrites'] } } }] }, { fileWrites: [], commands: [], turns: [] })
  assert.equal(rows[0].status, 'unswept')
})
