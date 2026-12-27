/**
 * AGENTS.md 只读展示 + 插件托管段写入（只写 <!-- dsh-ruleset:begin/end --> 之间）。
 * 写前备份到 .ruleset/backups/agents-<ts>.md；不碰用户手写区域。
 */
import fs from 'node:fs'
import path from 'node:path'
import { injectorCap } from './hygiene.js'
import { parseSentence } from './extract.js'

const BEGIN = '<!-- dsh-ruleset:begin -->'
const END = '<!-- dsh-ruleset:end -->'
const blockRe = new RegExp(`${BEGIN}[\\s\\S]*?${END}`, 'm')

export function agentsFile() {
  const home = process.env.DSH_HOME || path.join(process.env.HOME || '', '.dsh')
  return path.join(home, 'workspace', 'AGENTS.md')
}

function parseSections(text) {
  const lines = String(text || '').split('\n')
  const sections = []
  let cur = null
  const push = () => {
    if (!cur) return
    cur.text = cur.lines.join('\n')
    cur.bytes = Buffer.byteLength(cur.text, 'utf8')
    delete cur.lines
    sections.push(cur)
  }
  const inManaged = (i) => {
    // 判断该行是否落在托管块内
    return text.indexOf(BEGIN) >= 0 && i >= text.slice(0, text.indexOf(BEGIN)).split('\n').length - 1 && i < text.slice(0, text.indexOf(END) + END.length).split('\n').length
  }
  lines.forEach((line, i) => {
    const m = /^(#{1,3})\s+(.+?)\s*$/.exec(line)
    if (m) { push(); cur = { title: m[2], level: m[1].length, lines: [line], managed: inManaged(i) }; return }
    if (cur) cur.lines.push(line)
    else { cur = { title: '（文件头）', level: 0, lines: [line], managed: false } }
  })
  push()
  return sections
}


function diagnosticsOf(text, file) {
  const ws = path.dirname(file)
  const lines = String(text || '').split('\n')
  const longLines = []
  const deadPointers = []
  const machineCheckable = []
  const seen = new Set()
  lines.forEach((line, i) => {
    if (line.length > 200) longLines.push({ line: i + 1, chars: line.length })
    if (/(必须|不得|禁止|严禁|应当|务必|先.*再)/.test(line)) {
      try { const p = parseSentence(line); if (p?.bind) machineCheckable.push({ line: i + 1, bindType: p.bind.type, text: line.trim().slice(0, 120) }) } catch { /* ignore */ }
    }
    for (const m of line.matchAll(/`([^`\n]{2,120})`/g)) {
      const tok = m[1].trim()
      if (!/[\/]/.test(tok) || /^https?:/.test(tok) || /[{}*<>$]|YYYY|你的/.test(tok)) continue
      if (seen.has(tok)) continue
      seen.add(tok)
      const cand = tok.startsWith('~') ? path.join(process.env.HOME || '', tok.slice(1)) : (tok.startsWith('/') ? tok : path.join(ws, tok))
      if (!fs.existsSync(cand)) deadPointers.push({ line: i + 1, token: tok })
    }
  })
  return { longLines: longLines.slice(0, 20), deadPointers: deadPointers.slice(0, 20), machineCheckable: machineCheckable.slice(0, 20) }
}

export function readAgents() {
  const file = agentsFile()
  let text = ''
  let exists = false
  try { text = fs.readFileSync(file, 'utf8'); exists = true } catch { /* no file */ }
  const m = blockRe.exec(text)
  const managedContent = m ? m[0].replace(BEGIN, '').replace(END, '').trim() : ''
  const cap = injectorCap()
  const bytes = Buffer.byteLength(text, 'utf8')
  return {
    file, exists, bytes, cap, overCap: Boolean(cap && bytes > cap),
    sections: parseSections(text),
    managed: { present: Boolean(m), content: managedContent },
    begin: BEGIN, end: END,
    diagnostics: diagnosticsOf(text, file),
  }
}

export function saveManaged(content) {
  const file = agentsFile()
  let text = ''
  try { text = fs.readFileSync(file, 'utf8') } catch { /* new file */ }
  const body = `${BEGIN}\n${String(content || '').trim()}\n${END}`
  let next
  if (blockRe.test(text)) next = text.replace(blockRe, body)
  else next = (text.replace(/\s+$/, '') + (text ? '\n\n' : '') + body + '\n')
  const dir = path.join(process.env.HOME || '', '.dsh', 'workspace', '.ruleset', 'backups')
  let backup = null
  try {
    fs.mkdirSync(dir, { recursive: true })
    if (fs.existsSync(file)) {
      backup = path.join(dir, `agents-${Date.now()}.md`)
      fs.copyFileSync(file, backup)
    }
  } catch { /* backup best-effort */ }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, next)
  return { ok: true, file, backup, bytes: Buffer.byteLength(next, 'utf8'), cap: injectorCap() }
}
