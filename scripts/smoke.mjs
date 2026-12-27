#!/usr/bin/env node
/**
 * 升级冒烟：一条命令检查「模块可加载 → 规则源可读 → 状态文件存在 →（可选）运行中路由可达」。
 * 用法：
 *   node scripts/smoke.mjs
 *   node scripts/smoke.mjs --url http://127.0.0.1:3099 --token <token>
 * 退出码：0 = 全过，1 = 有失败（适配 CI 与升级后自检）。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const args = process.argv.slice(2)
const getArg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : '' }
const url = getArg('--url')
const token = getArg('--token')

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed += 1
}

// 1. Node 版本（DSH 0.4 要求 ^24.22.3 || >=26.13.1）
const [maj, min, patch] = process.versions.node.split('.').map(Number)
const nodeOk = (maj === 24 && (min > 22 || (min === 22 && patch >= 3))) || (maj > 26) || (maj === 26 && (min > 13 || (min === 13 && patch >= 1)))
check('node version', nodeOk, `v${process.versions.node}（需要 ^24.22.3 || >=26.13.1）`)

// 2. 模块可加载
const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'))
let mod
try { mod = await import('../lib/index.js') } catch (e) { check('plugin import', false, String(e?.message || e)) }
if (mod) check('plugin export', typeof mod.apply === 'function' && mod.name === 'dsh-ruleset', `name=${mod.name} inject=${(mod.inject || []).join(',')}`)

// 3. 规则源可读
try {
  const { resolveRuleSource } = await import('../lib/source.js')
  const src = resolveRuleSource('')
  check('rule source', src.kind !== 'none' || src.warnings?.length > 0, `kind=${src.kind} rules=${(src.policy?.rules || []).length}${src.file ? ` file=${src.file}` : ''}`)
} catch (e) { check('rule source', false, String(e?.message || e)) }

// 4. 状态文件
const ws = path.join(os.homedir(), '.dsh', 'workspace', '.ruleset')
for (const f of ['report.json', 'injected.log', 'guard.log']) {
  check(`state ${f}`, fs.existsSync(path.join(ws, f)), path.join(ws, f))
}

// 5. 可选：运行中实例路由
if (url && token) {
  for (const ep of ['report', 'update']) {
    try {
      const res = await fetch(`${url.replace(/\/$/, '')}/api/dsh-ruleset/${ep}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: token },
        body: '{}',
      })
      check(`route ${ep}`, res.ok, `HTTP ${res.status}`)
    } catch (e) { check(`route ${ep}`, false, String(e?.message || e)) }
  }
}

console.log(`\n${failed === 0 ? 'ALL PASS' : `${failed} FAILED`} (dsh-ruleset ${pkg.version})`)
process.exit(failed === 0 ? 0 : 1)
