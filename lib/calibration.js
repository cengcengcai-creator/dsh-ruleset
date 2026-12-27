/** 模型复核校准：用历史累积的复核结果做一致性统计（无人工标注时的近似指标）。 */
import fs from 'node:fs'
import path from 'node:path'

const histFile = () => path.join(process.env.HOME || '', '.dsh', 'workspace', '.ruleset', 'judge-history.jsonl')

export function appendJudge(results) {
  try {
    const f = histFile()
    fs.mkdirSync(path.dirname(f), { recursive: true })
    const lines = (results || []).map((r) => JSON.stringify({ at: r.at || new Date().toISOString(), id: r.id, verdict: r.verdict }))
    if (lines.length) fs.appendFileSync(f, lines.join('\n') + '\n')
  } catch { /* ignore */ }
}

export function calibration({ windowDays = 30 } = {}) {
  const f = histFile()
  const cutoff = Date.now() - windowDays * 86400 * 1000
  const rows = []
  try {
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      if (!line.trim()) continue
      try { const r = JSON.parse(line); if ((Date.parse(r.at) || 0) >= cutoff) rows.push(r) } catch { /* skip */ }
    }
  } catch { /* no history */ }
  const byRule = {}
  for (const r of rows) {
    const k = r.id || '?'
    byRule[k] = byRule[k] || { total: 0, verdicts: {} }
    byRule[k].total += 1
    byRule[k].verdicts[r.verdict || 'unknown'] = (byRule[k].verdicts[r.verdict || 'unknown'] || 0) + 1
  }
  const rules = Object.entries(byRule).map(([id, v]) => {
    const top = Object.entries(v.verdicts).sort((a, b) => b[1] - a[1])[0] || ['unknown', 0]
    return { id, total: v.total, verdicts: v.verdicts, dominant: top[0], consistency: v.total ? Number((top[1] / v.total).toFixed(2)) : null }
  })
  const total = rules.reduce((a, r) => a + r.total, 0)
  const weighted = total ? rules.reduce((a, r) => a + r.consistency * r.total, 0) / total : null
  return { windowDays, samples: total, consistency: weighted === null ? null : Number(weighted.toFixed(2)), rules, note: '无人工标注时的历史一致性；不是 kappa，也不是准确率' }
}
