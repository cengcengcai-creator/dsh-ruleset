/**
 * 版本更新检查：查 npm registry 的 latest，与本包版本比较。
 * 只读、带缓存（默认 6 小时）、1.5 秒超时；失败静默，绝不阻塞报告。
 */
import fs from 'node:fs'
import path from 'node:path'
import https from 'node:https'

const NAME = 'dsh-ruleset'
const TTL_MS = 6 * 60 * 60 * 1000
const TIMEOUT_MS = 1500

const dir = () => path.join(process.env.HOME || '', '.dsh', 'workspace', '.ruleset')
const cacheFile = () => path.join(dir(), 'update.json')

export function currentVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    return String(pkg.version || '')
  } catch { return '' }
}

function readCache() {
  try { return JSON.parse(fs.readFileSync(cacheFile(), 'utf8')) } catch { return null }
}

function writeCache(obj) {
  try { fs.mkdirSync(dir(), { recursive: true }); fs.writeFileSync(cacheFile(), JSON.stringify(obj)) } catch { /* 缓存失败不影响主流程 */ }
}

function fetchLatest() {
  return new Promise((resolve) => {
    const req = https.get(`https://registry.npmjs.org/${NAME}/latest`, { timeout: TIMEOUT_MS }, (res) => {
      let body = ''
      res.on('data', (c) => { body += String(c) })
      res.on('end', () => {
        try { resolve(String(JSON.parse(body).version || '')) } catch { resolve('') }
      })
    })
    req.on('timeout', () => { req.destroy(); resolve('') })
    req.on('error', () => resolve(''))
  })
}

const cmp = (a, b) => {
  const pa = a.split(/[.-]/).map((x) => Number(x) || 0)
  const pb = b.split(/[.-]/).map((x) => Number(x) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}

/** 返回 {current, latest, outdated, checkedAt, changelog}；失败时 latest 为空。 */
export async function checkUpdate({ force = false } = {}) {
  const current = currentVersion()
  const cache = readCache()
  const fresh = cache && Date.now() - Number(cache.checkedAt || 0) < TTL_MS
  let latest = cache?.latest || ''
  let checkedAt = Number(cache?.checkedAt || 0)
  if (force || !fresh) {
    const got = await fetchLatest()
    if (got) { latest = got; checkedAt = Date.now(); writeCache({ latest, checkedAt }) }
  }
  return {
    current,
    latest: latest || '',
    outdated: Boolean(latest && current && cmp(latest, current) > 0),
    checkedAt: checkedAt || null,
    changelog: 'https://github.com/cengcengcai-creator/dsh-ruleset/blob/main/CHANGELOG.md',
    releases: 'https://github.com/cengcengcai-creator/dsh-ruleset/releases',
  }
}
