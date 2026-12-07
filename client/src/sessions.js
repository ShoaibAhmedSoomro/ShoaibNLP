// Chat sessions: pure helpers plus localStorage persistence.
// A session is { id, title, messages: [{ sender: 'user'|'ai', message, attachments?, error?, model?, ms? }], updatedAt }.

const KEY = 'shoaibnlp.sessions.v1'

export const newSession = () => ({
  id: Math.random().toString(36).slice(2, 10),
  title: 'New chat',
  messages: [],
  updatedAt: Date.now(),
})

export const titleFrom = (text) => {
  const line = text.trim().split('\n')[0]
  return line.length > 48 ? `${line.slice(0, 47).trimEnd()}…` : line || 'New chat'
}

export const addMessage = (sessions, id, message) =>
  sessions.map((s) =>
    s.id !== id
      ? s
      : {
          ...s,
          title: s.messages.length === 0 && message.sender === 'user' ? titleFrom(message.message || message.attachments?.[0]?.name || '') : s.title,
          messages: [...s.messages, message],
          updatedAt: Date.now(),
        },
  )

// For retry: drop everything after the last user message (a partial reply and its error), so the
// conversation ends on the user turn again.
export const dropAfterLastUser = (sessions, id) =>
  sessions.map((s) => (s.id === id ? { ...s, messages: s.messages.slice(0, s.messages.findLastIndex((m) => m.sender === "user") + 1) } : s))

// Newest first, split into "Today" and "Earlier".
export const groupByDay = (sessions, now = Date.now()) => {
  const startOfDay = new Date(now).setHours(0, 0, 0, 0)
  const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)
  return [
    { label: 'Today', items: sorted.filter((s) => s.updatedAt >= startOfDay) },
    { label: 'Earlier', items: sorted.filter((s) => s.updatedAt < startOfDay) },
  ].filter((g) => g.items.length)
}

export const loadSessions = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return [] // private mode or corrupted storage: start fresh rather than crash
  }
}

// Drops attached image data (keeping the names) so the chats themselves still fit in storage.
export const withoutImageData = (sessions) => sessions.map((s) => ({
  ...s,
  messages: s.messages.map((m) => (m.attachments?.some((a) => a.data)
    ? { ...m, attachments: m.attachments.map(({ data, ...a }) => (data ? { ...a, lost: true } : a)) }
    : m)),
}))

// Keeps saved chats under `cap` characters by dropping image data from the oldest chats first, leaving room in
// localStorage for keys, skills and settings.
export const fitImages = (sessions, cap) => {
  let out = sessions
  const oldestFirst = [...sessions].sort((a, b) => a.updatedAt - b.updatedAt).map((s) => s.id)
  for (const id of oldestFirst) {
    if (JSON.stringify(out).length <= cap) break
    out = out.map((s) => (s.id === id ? withoutImageData([s])[0] : s))
  }
  return out
}

const SESSIONS_CAP = 3_000_000

// shortcut: attachments live in localStorage (~5 MB, shared with keys and skills); old chats lose image data past
// SESSIONS_CAP, and if the store is still full, all image data goes rather than every chat. Move attachment bytes
// to IndexedDB if people keep many images.
export const saveSessions = (sessions, store = localStorage) => {
  const keep = fitImages(sessions.filter((s) => s.messages.length), SESSIONS_CAP) // empty chats are not worth keeping
  try {
    store.setItem(KEY, JSON.stringify(keep))
  } catch {
    try {
      store.setItem(KEY, JSON.stringify(withoutImageData(keep)))
      console.warn('Storage is full: attached images were not saved')
    } catch (e) {
      console.warn('Could not save chats', e)
    }
  }
}
