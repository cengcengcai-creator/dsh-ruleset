import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-cal-'))
process.env.HOME = dir
const { appendJudge, calibration } = await import('../lib/calibration.js')

test('历史一致性统计', () => {
  appendJudge([{ id: 'r1', verdict: 'pass', at: new Date().toISOString() }, { id: 'r1', verdict: 'pass', at: new Date().toISOString() }, { id: 'r1', verdict: 'violation', at: new Date().toISOString() }])
  const c = calibration({ windowDays: 30 })
  assert.equal(c.samples, 3)
  assert.equal(c.rules[0].consistency, 0.67)
})
