import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-agents-'))
process.env.HOME = dir
process.env.DSH_HOME = path.join(dir, '.dsh')
const ws = path.join(dir, '.dsh', 'workspace')
fs.mkdirSync(ws, { recursive: true })
const f = path.join(ws, 'AGENTS.md')
fs.writeFileSync(f, '# 标题\n\n手写内容\n`notes/nonexistent-xyz.md`\n\n' + '长'.repeat(250) + '\n')

const { readAgents, saveManaged } = await import('../lib/agents.js')

test('AGENTS 读章节能解析，并检出死指针与长行', () => {
  const a = readAgents()
  assert.equal(a.exists, true)
  assert.ok(a.sections.length >= 1)
  assert.equal(a.diagnostics.deadPointers.length, 1)
  assert.equal(a.diagnostics.longLines.length, 1)
})

test('托管段写入不动手写区，且写前备份', () => {
  const r = saveManaged('- 测试托管规则')
  assert.equal(r.ok, true)
  const a = readAgents()
  assert.equal(a.managed.present, true)
  assert.ok(a.managed.content.includes('测试托管规则'))
  assert.ok(fs.readFileSync(f, 'utf8').includes('手写内容'))
  assert.ok(r.backup && fs.existsSync(r.backup))
})
