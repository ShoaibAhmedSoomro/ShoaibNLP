import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import ChatBody from './components/ChatBody'
import Create from './components/Create'
import ChatInput from './components/ChatInput'
import ModelPicker from './components/ModelPicker'
import Settings from './components/Settings'
import Sidebar from './components/Sidebar'
import { MenuIcon } from './components/Icons'
import { fetchCatalog, fetchMediaCatalog, fetchModels, streamResponse } from './api'
import { addMessage, dropAfterLastUser, loadSessions, newSession, saveSessions } from './sessions'
import { loadSelection, modelName, resolveSelection, saveSelection } from './selection'
import { applyEvent, newLive, toMessage } from './stream'
import { customId, loadVault, requestFor, saveVault } from './vault'
import { activeSkills, loadPlugins, loadSkills, savePlugins, saveSkills } from './skills'

const TOOLS_KEY = 'shoaibnlp.tools'
const loadToolsOn = () => {
  try {
    return localStorage.getItem(TOOLS_KEY) !== 'off'
  } catch {
    return true
  }
}

function App() {
  const [sessions, setSessions] = useState(() => {
    const saved = loadSessions()
    return saved.length ? saved : [newSession()]
  })
  const [activeId, setActiveId] = useState(() => sessions[0].id)
  const [drawerOpen, setDrawerOpen] = useState(false)
  // The reply being streamed lives here, outside `sessions`, so localStorage isn't rewritten on every token.
  const [live, setLive] = useState(null)
  const abortRef = useRef(null)
  const [toolsOn, setToolsOn] = useState(loadToolsOn)
  const [savedSelection, setSavedSelection] = useState(loadSelection)
  const [refreshing, setRefreshing] = useState(false)
  // Bring-your-own-key: keys, skills and plugins live in this browser.
  const [vault, setVault] = useState(loadVault)
  const [skills, setSkills] = useState(loadSkills)
  const [plugins, setPlugins] = useState(loadPlugins)
  const [settings, setSettings] = useState(null) // null | tab id
  const [view, setView] = useState('chat') // chat | create

  const active = sessions.find((s) => s.id === activeId) ?? sessions[0]
  const catalogQuery = useQuery({ queryKey: ['catalog'], queryFn: fetchCatalog, staleTime: Infinity, retry: false, refetchOnWindowFocus: false })
  const catalog = catalogQuery.data
  const mediaQuery = useQuery({ queryKey: ['media'], queryFn: fetchMediaCatalog, staleTime: Infinity, retry: false, refetchOnWindowFocus: false })

  // Model lists the server can give without your key: its own keys on your computer, Ollama, OpenRouter's public list.
  const keylessIds = (catalog?.providers ?? []).filter((p) => !p.custom && (p.serverReady || p.publicModels) && !vault.providers[p.id]).map((p) => p.id)
  const keylessQuery = useQuery({
    queryKey: ['keyless', keylessIds.join()],
    queryFn: () => Promise.allSettled(keylessIds.map((id) => fetchModels({ provider: id }))).then((rs) =>
      Object.fromEntries(rs.map((r, i) => [keylessIds[i], r.status === 'fulfilled' ? { models: r.value } : { error: r.reason.message }]))),
    enabled: Boolean(catalog) && keylessIds.length > 0, staleTime: 5 * 60 * 1000, retry: false, refetchOnWindowFocus: false,
  })

  const providers = useMemo(() => {
    if (!catalog) return undefined
    const keyless = keylessQuery.data ?? {}
    return [
      ...catalog.providers.filter((p) => !p.custom).map((p) => {
        const saved = vault.providers[p.id]
        if (saved) return { id: p.id, name: p.name, configured: true, models: saved.models }
        if (p.serverReady) return { id: p.id, name: p.name, configured: true, models: keyless[p.id]?.models ?? [], error: keyless[p.id]?.error }
        return { id: p.id, name: p.name, configured: false, models: keyless[p.id]?.models ?? [], setup: `Add your ${p.name} key in Settings` }
      }),
      ...vault.custom.map((c) => ({ id: customId(c), name: c.name, configured: true, models: c.models })),
    ]
  }, [catalog, vault, keylessQuery.data])

  const selection = resolveSelection(providers, savedSelection)
  const selectionName = selection && modelName(providers, selection.provider, selection.model)
  const sentSkills = useMemo(() => activeSkills(skills, plugins), [skills, plugins])

  useEffect(() => saveSessions(sessions), [sessions])
  useEffect(() => saveSelection(selection), [selection?.provider, selection?.model]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => saveVault(vault), [vault])
  useEffect(() => {
    const problem = saveSkills(skills) || savePlugins(plugins)
    if (problem) console.warn(problem)
  }, [skills, plugins])
  useEffect(() => {
    try {
      localStorage.setItem(TOOLS_KEY, toolsOn ? 'on' : 'off')
    } catch (e) {
      console.warn('Could not save the tools setting', e)
    }
  }, [toolsOn])

  // While the drawer is open the page behind it is inert; focus returns to the menu button on close.
  const mainRef = useRef(null)
  const menuRef = useRef(null)
  const wasOpen = useRef(false)
  useEffect(() => {
    mainRef.current.inert = drawerOpen
    if (wasOpen.current && !drawerOpen) menuRef.current?.focus()
    wasOpen.current = drawerOpen
  }, [drawerOpen])

  // Provider, model, key, tools and skills are captured at send time, so changing them mid-reply can't mislabel it.
  const send = async (sessionId, history) => {
    if (!selection || abortRef.current) return
    // shortcut: checks the skills payload size here; above ~3.5 MB the request would hit the server/Vercel body limit.
    if (JSON.stringify(sentSkills).length > 3_500_000) {
      setSessions((prev) => addMessage(prev, sessionId, { sender: 'ai', error: true, message: 'Your enabled skills and plugins are too large to send. Turn some off in Settings.' }))
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    let current = newLive(sessionId, selection.provider, selection.model)
    setLive(current)
    const name = modelName(providers, selection.provider, selection.model)
    const commit = (extra) => setSessions((prev) => {
      let next = prev
      if (current.parts.length > 0) next = addMessage(next, sessionId, toMessage(current, { modelName: name, stopped: extra?.stopped }))
      if (extra?.error) next = addMessage(next, sessionId, { sender: 'ai', error: true, message: extra.error })
      return next
    })
    try {
      await streamResponse({
        ...requestFor(vault, selection.provider),
        model: selection.model,
        tools: toolsOn,
        toolKeys: toolsOn ? vault.tools : undefined, // only the keys this request can use
        skills: sentSkills,
        messages: history,
        signal: controller.signal,
        onEvent: (event) => {
          current = applyEvent(current, event)
          setLive(current)
        },
      })
      commit()
    } catch (error) {
      if (controller.signal.aborted) commit({ stopped: true })
      else commit({ error: error.message })
    } finally {
      abortRef.current = null
      setLive(null)
    }
  }

  const stop = () => abortRef.current?.abort()
  const busy = live !== null

  const sendMessage = (text, attachments = []) => {
    if (busy) return
    const message = { sender: 'user', message: text, ...(attachments.length ? { attachments } : {}) }
    setSessions((prev) => addMessage(prev, active.id, message))
    send(active.id, [...active.messages, message])
  }

  const retry = () => {
    const history = active.messages.slice(0, active.messages.findLastIndex((m) => m.sender === 'user') + 1)
    setSessions((prev) => dropAfterLastUser(prev, active.id))
    send(active.id, history)
  }

  // Re-fetch every list: your keys' providers and custom endpoints, plus the keyless ones.
  const refreshModels = async () => {
    setRefreshing(true)
    try {
      const saved = await Promise.allSettled(Object.entries(vault.providers).map(async ([id, p]) => [id, await fetchModels({ provider: id, apiKey: p.key, refresh: true })]))
      const custom = await Promise.allSettled(vault.custom.map(async (c) => [c.id, await fetchModels({ provider: 'custom', baseUrl: c.baseUrl, apiKey: c.key || undefined })]))
      const got = (rs) => Object.fromEntries(rs.filter((r) => r.status === 'fulfilled').map((r) => r.value))
      const fresh = got(saved)
      const freshCustom = got(custom)
      setVault((v) => ({
        ...v,
        providers: Object.fromEntries(Object.entries(v.providers).map(([id, p]) => [id, fresh[id] ? { ...p, models: fresh[id], checkedAt: Date.now() } : p])),
        custom: v.custom.map((c) => (freshCustom[c.id] ? { ...c, models: freshCustom[c.id] } : c)),
      }))
      await keylessQuery.refetch()
    } finally {
      setRefreshing(false)
    }
  }

  const startChat = () => {
    setDrawerOpen(false)
    if (!active.messages.length) return // already on an empty chat
    const s = newSession()
    setSessions((prev) => [s, ...prev.filter((p) => p.messages.length)])
    setActiveId(s.id)
  }

  const openChat = (id) => {
    setActiveId(id)
    setDrawerOpen(false)
  }

  const deleteChat = (id) => {
    if (live?.sessionId === id) stop() // don't keep streaming into a chat that's gone
    const rest = sessions.filter((s) => s.id !== id)
    const next = rest.length ? rest : [newSession()]
    setSessions(next)
    if (id === active.id) setActiveId(next[0].id)
  }

  const openSettings = (tab = 'providers') => {
    setDrawerOpen(false)
    setSettings(tab)
  }

  const state = busy ? 'working'
    : catalogQuery.isError ? 'offline'
    : catalogQuery.isLoading ? 'checking'
    : selection ? 'ready' : 'setup'
  const canSend = !busy && Boolean(selection)

  return (
    <div className="app">
      <Sidebar
        sessions={sessions}
        activeId={active.id}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onNew={startChat}
        onOpen={openChat}
        onDelete={deleteChat}
        onSettings={() => openSettings()}
        view={view}
        onView={(v) => { setView(v); setDrawerOpen(false) }}
      />

      <main className="main" ref={mainRef}>
        <header className="topbar">
          <button type="button" ref={menuRef} className="icon-btn menu-btn" aria-label="Open chats" aria-expanded={drawerOpen}
            aria-controls="chats" onClick={() => setDrawerOpen(true)}>
            <MenuIcon />
          </button>
          <h1 className="topbar-title">{view === 'create' ? 'Create' : active.title}</h1>
          {view === 'chat' && <ModelPicker
            providers={providers}
            loading={catalogQuery.isLoading}
            error={catalogQuery.error}
            selection={selection}
            selectionName={selectionName}
            state={state}
            onSelect={setSavedSelection}
            onRefresh={refreshModels}
            refreshing={refreshing}
            onOpenSettings={() => openSettings('providers')}
          />}
        </header>

        {view === 'create' ? (
          <Create catalog={mediaQuery.data} catalogError={mediaQuery.error} vault={vault} onOpenSettings={openSettings} />
        ) : (<>

        <ChatBody
          key={active.id}
          messages={active.messages}
          live={live?.sessionId === active.id ? live : null}
          liveModel={live ? modelName(providers, live.provider, live.model) : null}
          modelLabel={selectionName}
          onRetry={busy ? null : retry}
          onPick={sendMessage}
          canPick={canSend}
          setupNeeded={state === 'setup'}
          toolsOn={toolsOn}
          onOpenSettings={() => openSettings('providers')}
        />

        <ChatInput sendMessage={sendMessage} busy={busy} onStop={stop} disabled={!selection}
          toolsOn={toolsOn} onToggleTools={() => setToolsOn((v) => !v)} toolInfo={catalog?.tools} skills={sentSkills}
          disabledHint={state === 'offline' ? "Can't reach the server" : 'Add an API key in Settings to start'} />
        </>)}
      </main>

      <Settings
        open={settings !== null}
        tab={settings ?? 'providers'}
        onTab={setSettings}
        onClose={() => setSettings(null)}
        catalog={catalog}
        mediaCatalog={mediaQuery.data}
        vault={vault}
        setVault={setVault}
        skills={skills}
        setSkills={setSkills}
        plugins={plugins}
        setPlugins={setPlugins}
      />
    </div>
  )
}

export default App
