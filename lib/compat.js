/**
 * 宿主 API 适配层：把跨版本调用收口在这里，升级 DSH 时优先只改这一处。
 * 0.4 实测：ctx.on(event, handler) 两参签名仍有效；0.4 只要求第三个 prepend 用 EventOptions 对象。
 */
export function registerSection(ctx, section) {
  return ctx.systemPrompt.section(section)
}

export function registerTool(ctx, spec) {
  return ctx.tools.register(spec)
}

export function registerFetchRoute(conn, route) {
  return conn.fetch.register(route)
}

export function onToolEvent(ctx, event, handler) {
  return ctx.on(event, handler)
}


/** 只读工具：不计数、不触发 declare-first 审批（与审计口径保持一致）。 */
export const READONLY_TOOLS = new Set(['read', 'grep', 'glob', 'ls', 'list', 'list_dir', 'stat', 'read_file', 'job_list', 'list_agents'])
export const isReadOnlyTool = (name) => READONLY_TOOLS.has(String(name || ''))

/** 用户显式短任务豁免关键词（只在当轮有效）。 */
export const USER_EXEMPT_RE = /查一下|看一下|直接做|不用声明|不用计划|无需声明|无需计划|简单看一下|just do it|quick look/i
