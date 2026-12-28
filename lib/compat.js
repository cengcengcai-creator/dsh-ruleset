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
