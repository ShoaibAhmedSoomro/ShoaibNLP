// A streamed reply is a list of parts in arrival order: text segments and tool steps.
// Pure helpers, so the UI and the saved chat share one shape (checked in sessions.check.js).

export const newLive = (sessionId, provider, model) => ({ sessionId, provider, model, startedAt: Date.now(), parts: [], notices: [] })

export function applyEvent(live, e) {
  const parts = live.parts
  switch (e.type) {
    case 'text': {
      const last = parts.at(-1)
      if (last?.type === 'text') return { ...live, parts: [...parts.slice(0, -1), { ...last, text: last.text + e.delta }] }
      return { ...live, parts: [...parts, { type: 'text', text: e.delta }] }
    }
    case 'tool_start':
      return { ...live, parts: [...parts, { type: 'tool', id: e.id, name: e.name, label: e.label, status: 'running' }] }
    case 'tool_end':
      return {
        ...live,
        parts: parts.map((p) => (p.type === 'tool' && p.id === e.id
          ? { ...p, status: e.ok ? 'done' : 'failed', preview: e.preview, error: e.error } : p)),
      }
    case 'notice':
      return { ...live, notices: [...live.notices, e.message] }
    default:
      return live
  }
}

export const textOf = (parts) => parts.filter((p) => p.type === 'text').map((p) => p.text).join('').trim()

// What gets saved when a reply ends (finished, stopped or failed part-way).
export const toMessage = (live, { modelName, stopped = false } = {}) => ({
  sender: 'ai',
  message: textOf(live.parts),
  parts: live.parts.map((p) => (p.type === 'tool' && p.status === 'running' ? { ...p, status: 'failed', error: stopped ? 'stopped' : 'interrupted' } : p)),
  notices: stopped ? [...live.notices, 'Stopped.'] : live.notices,
  provider: live.provider,
  model: live.model,
  modelName,
  ms: Date.now() - live.startedAt,
})

// Groups consecutive tool parts so the UI can show them as one block of steps between text.
export const groupParts = (parts) =>
  parts.reduce((out, p) => {
    if (p.type === 'tool' && out.at(-1)?.type === 'tools') out.at(-1).steps.push(p)
    else out.push(p.type === 'tool' ? { type: 'tools', steps: [p] } : p)
    return out
  }, [])
