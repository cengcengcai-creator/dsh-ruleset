import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validatePolicy } from '../lib/validate.js'

test('合法 policy 通过', () => {
  const ok = { version: 1, rules: [{ id: 'a-1', kind: 'protocol', title: 't', text: 'x', observe: { metric: 'm', bind: { type: 'regex', pattern: 'rm\\s' } } }] }
  assert.equal(validatePolicy(ok).ok, true)
})

test('缺 version / rules 报错', () => {
  assert.equal(validatePolicy({}).ok, false)
  assert.equal(validatePolicy({ version: 1 }).ok, false)
})

test('id 非 kebab-case 报错', () => {
  const bad = { version: 1, rules: [{ id: 'Bad_ID', kind: 'protocol', title: 't', text: 'x' }] }
  assert.equal(validatePolicy(bad).ok, false)
})

test('id 重复报错', () => {
  const bad = { version: 1, rules: [{ id: 'a', kind: 'protocol', title: 't', text: 'x' }, { id: 'a', kind: 'protocol', title: 't', text: 'x' }] }
  assert.equal(validatePolicy(bad).ok, false)
})

test('未知谓词类型报错', () => {
  const bad = { version: 1, rules: [{ id: 'a', kind: 'protocol', title: 't', text: 'x', observe: { metric: 'm', bind: { type: 'nope' } } }] }
  assert.equal(validatePolicy(bad).ok, false)
})

test('坏正则报错', () => {
  const bad = { version: 1, rules: [{ id: 'a', kind: 'protocol', title: 't', text: 'x', observe: { metric: 'm', bind: { type: 'regex', pattern: '(' } } }] }
  assert.equal(validatePolicy(bad).ok, false)
})

test('declare-first 的策略参数校验：enforce 枚举、正则与数组字段', () => {
  const good = {
    version: 1,
    rules: [{ id: 'a', kind: 'protocol', title: 't', text: 'x', observe: { metric: 'm', bind: {
      type: 'declare-first', enforce: 'deny', maxExemptCalls: 0, planPattern: '计划|步骤', exemptTools: ['read'], exemptWords: ['直接做'],
    } } }],
  }
  assert.equal(validatePolicy(good).ok, true)
  const badEnforce = structuredClone(good)
  badEnforce.rules[0].observe.bind.enforce = 'block'
  assert.equal(validatePolicy(badEnforce).ok, false)
  const badPattern = structuredClone(good)
  badPattern.rules[0].observe.bind.planPattern = '('
  assert.equal(validatePolicy(badPattern).ok, false)
  const badTools = structuredClone(good)
  badTools.rules[0].observe.bind.exemptTools = 'read'
  assert.equal(validatePolicy(badTools).ok, false)
})

test('approval-gated 的 patterns 校验：缺配置给 warning，坏正则给 error', () => {
  const missing = { version: 1, rules: [{ id: 'a', kind: 'constraint', title: 't', text: 'x', observe: { metric: 'm', bind: { type: 'approval-gated' } } }] }
  const vm = validatePolicy(missing)
  assert.equal(vm.ok, true)
  assert.ok(vm.warnings.some((w) => w.includes('patterns')))
  const bad = { version: 1, rules: [{ id: 'a', kind: 'constraint', title: 't', text: 'x', observe: { metric: 'm', bind: { type: 'approval-gated', patterns: ['('] } } }] }
  assert.equal(validatePolicy(bad).ok, false)
})
