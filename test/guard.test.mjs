import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-guard-'))
process.env.HOME = dir
process.env.DSH_HOME = path.join(dir, '.dsh')
const ws = path.join(dir, '.dsh', 'workspace')
fs.mkdirSync(ws, { recursive: true })
fs.writeFileSync(path.join(ws, 'policy.yaml'), `version: 1
rules:
  - id: risky
    kind: constraint
    title: 风险命令
    text: 风险命令先审批
    observe:
      metric: m
      bind:
        type: regex
        pattern: '\\bsudo\\b|\\bchmod\\s+777\\b|\\bosascript\\b|publish\\b|\\bgit\\b.*\\bpush\\b|\\bgh\\s+api\\b.*-X\\s+PUT\\b|\\bcurl\\b.*-X\\s+POST\\b|>\\s*/etc/'
        requireApproval: true
        excludeLocalUrl: true
  - id: hard-deny
    kind: constraint
    title: 绝对禁止
    text: 绝不输出内部标记
    observe:
      metric: m2
      bind:
        type: regex
        pattern: 'TOP_SECRET_[A-Z]+'
        enforce: deny
`)

const { registerGuard } = await import('../lib/guard.js')

const run = async (cmd) => {
  let handler = null
  const ctx = { on: (ev, fn) => { if (ev === 'tools/pre-execute') handler = fn; return () => {} } }
  registerGuard(ctx, {})
  assert.ok(handler, '守卫未注册 handler')
  return handler({ name: 'bash', arguments: { command: cmd } }, async () => ({ kind: 'allow' }))
}

test('风险命令返回 ask，且审批理由带命令摘要', async () => {
  for (const cmd of ['sudo ls', 'chmod 777 /tmp/x', 'osascript -e 1', 'echo x > /etc/hosts', 'npm publish', 'git -c x=y push origin main', 'gh api -X PUT repos/a/b -f x=y']) {
    const d = await run(cmd)
    assert.equal(d.kind, 'ask', cmd + ' 应被拦截')
    assert.match(d.reason, /风险命令/)
    assert.ok(d.reason.includes(cmd.split(' ')[0]), 'reason 应含动作摘要而非只有工具名')
    assert.ok(d.displayReason?.zh?.includes(cmd.split(' ')[0]))
  }
})

test('普通命令与引号内的字样放行', async () => {
  for (const cmd of ['ls -la', 'node -e "console.log(1)"', 'git status', 'echo "sudo rm"', 'echo "git push"', 'echo "npm publish"']) {
    const d = await run(cmd)
    assert.equal(d.kind, 'allow', cmd + ' 不应被拦截')
  }
})

test('本地 URL 按 policy 的 excludeLocalUrl 豁免', async () => {
  const d = await run('curl -X POST http://localhost:3000/api -d x=1')
  assert.equal(d.kind, 'allow')
})

test('审批摘要与日志对凭据脱敏', async () => {
  const fakeSecret = ['sk', 'abcdefghijklmnopqrstuvwxyz012345'].join('-')
  const d = await run(`curl -X POST https://example.com/api -H "Authorization: Bearer ${fakeSecret}"`)
  assert.equal(d.kind, 'ask')
  assert.match(d.reason, /\[已脱敏\]/)
  assert.ok(!d.reason.includes(fakeSecret))
  const log = fs.readFileSync(path.join(ws, '.ruleset', 'guard.log'), 'utf8')
  assert.ok(!log.includes(fakeSecret))
})

test('policy 的 enforce: deny 会直接阻止，且不回显命令内容', async () => {
  const d = await run('echo TOP_SECRET_VALUE')
  assert.equal(d.kind, 'deny')
  assert.match(d.reason, /绝对禁止/)
  assert.ok(!d.reason.includes('TOP_SECRET_VALUE'))
  const log = fs.readFileSync(path.join(ws, '.ruleset', 'guard.log'), 'utf8')
  assert.ok(!log.includes('TOP_SECRET_VALUE'))
})
