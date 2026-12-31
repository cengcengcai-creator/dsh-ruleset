import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-facts-approval-'))
process.env.HOME = dir
const sessionDir = path.join(dir, '.dsh', 'sessions', 'ws', 's1')
fs.mkdirSync(sessionDir, { recursive: true })
const now = Date.now()
const rows = [
  { type: 'turn/start', seq: 1, time: now },
  { type: 'assistant/message', seq: 2, time: now + 1, data: {
    turn: 1, step: 1, stream: [],
    message: { role: 'assistant', content: [
      { type: 'reasoning', text: '内部推理不应算声明' },
      { type: 'text', text: '计划：先声明再执行' },
    ] },
  } },
  { type: 'tool/call', seq: 3, time: now + 2, data: { name: 'bash', arguments: JSON.stringify({ command: 'npm publish' }), callId: 'call_1' } },
  { type: 'approval/asked', seq: 4, time: now + 3, data: { id: 'ap1', callId: 'call_1', toolName: 'bash', reason: 'approval' } },
  { type: 'approval/decided', seq: 5, time: now + 4, data: { id: 'ap1', outcome: 'allowed-once' } },
  { type: 'tool/result', seq: 6, time: now + 5, data: { message: { toolCallId: 'call_1' }, isError: false } },
  { type: 'turn/end', seq: 7, time: now + 6 },
]
fs.writeFileSync(
  path.join(sessionDir, 'session.v4.jsonl.zstd'),
  zlib.zstdCompressSync(Buffer.from(rows.map((r) => JSON.stringify(r)).join('\n') + '\n')),
)

const { buildFacts } = await import('../lib/facts.js')
const { PREDICATES } = await import('../lib/predicates.js')

test('审批结论按 callId 回填：allowed-once 不再被记成未审批', () => {
  const facts = buildFacts(24)
  assert.equal(facts.commands.length, 1)
  assert.equal(facts.commands[0].approval, 'allowed-once')
  const r = PREDICATES['approval-gated'](facts, { patterns: ['npm\\s+publish'] })
  assert.equal(r.hits, 0)
  assert.equal(r.base, 1)
})

test('DSH v4 assistant/message 的计划文本被 facts 捕获，审计不再误判', () => {
  const facts = buildFacts(24)
  assert.equal(facts.turns.length, 1)
  assert.match(facts.turns[0].preCallText, /计划：先声明再执行/)
  assert.ok(!facts.turns[0].preCallText.includes('内部推理'))
  const r = PREDICATES['declare-first'](facts, {
    enforce: 'deny', maxExemptCalls: 0, planPattern: '计划|步骤', exemptTools: [], exemptWords: [],
  })
  assert.equal(r.hits, 0)
  assert.equal(r.base, 1)
})
