import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertIcon, CheckIcon, ChevronIcon, KeyIcon, ProviderLogo, RefreshIcon, SearchIcon, SpinnerIcon } from './Icons'

// shortcut: renders at most this many rows; search narrows big lists (OpenRouter has ~450). Virtualize if that ever feels slow.
const MAX_ROWS = 150

const STATE_LABEL = { ready: 'Ready', working: 'Working', offline: 'Server offline', setup: 'Add a key', checking: 'Connecting' }

const ModelPicker = ({ providers, loading, error, selection, selectionName, state, onSelect, onRefresh, refreshing, onOpenSettings }) => {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState(selection?.provider)
  const [query, setQuery] = useState('')
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const searchRef = useRef(null)
  const wasOpen = useRef(false)

  useEffect(() => {
    if (open) {
      setTab(selection?.provider ?? providers?.find((p) => p.configured)?.id ?? providers?.[0]?.id)
      setQuery('')
      requestAnimationFrame(() => searchRef.current?.focus())
    } else if (wasOpen.current) {
      triggerRef.current?.focus()
    }
    wasOpen.current = open
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // Escape and outside clicks close the picker.
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    const onDown = (e) => !rootRef.current?.contains(e.target) && setOpen(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [open])

  // Keep the chosen provider visible (the list scrolls sideways on phones).
  useEffect(() => {
    if (open) rootRef.current?.querySelector('.picker-provider[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [open, tab])

  const current = providers?.find((p) => p.id === tab)
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = current?.models ?? []
    return q ? list.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)) : list
  }, [current, query])

  const pick = (model) => {
    onSelect({ provider: current.id, model: model.id })
    setOpen(false)
  }

  return (
    <div className="picker" ref={rootRef}>
      <button type="button" ref={triggerRef} className="picker-trigger" data-state={state}
        aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {selection && <ProviderLogo id={selection.provider} />}
        <span className="picker-model">{selection ? selectionName : 'Choose a model'}</span>
        <span className="status-dot" aria-hidden="true" />
        <span className="status-label">{STATE_LABEL[state]}</span>
        <ChevronIcon />
      </button>

      {open && (
        <div className="picker-panel" role="dialog" aria-label="Choose AI provider and model">
          <nav className="picker-providers" aria-label="Providers">
            {(providers ?? []).map((p) => (
              <button key={p.id} type="button" className="picker-provider" aria-pressed={p.id === tab} onClick={() => { setTab(p.id); setQuery('') }}>
                <ProviderLogo id={p.id} size={18} />
                <span className="picker-provider-name">{p.name}</span>
                {p.error ? <AlertIcon className="picker-provider-flag picker-flag-error" /> : !p.configured ? <KeyIcon className="picker-provider-flag" /> : null}
              </button>
            ))}
            {loading && <p className="picker-note"><SpinnerIcon className="spin" /> Loading providers…</p>}
            {error && <p className="picker-note picker-note-error">{error.message}</p>}
          </nav>

          <div className="picker-models">
            <div className="picker-search">
              <SearchIcon />
              <input ref={searchRef} type="search" placeholder={current ? `Search ${current.name} models` : 'Search models'}
                aria-label="Search models" value={query} onChange={(e) => setQuery(e.target.value)} />
              {onRefresh && (
                <button type="button" className="icon-btn picker-refresh" onClick={onRefresh} aria-label="Refresh model lists" disabled={refreshing}>
                  <RefreshIcon className={refreshing ? 'spin' : undefined} />
                </button>
              )}
            </div>

            {current && !current.configured && (
              <div className="picker-setup">
                <KeyIcon />
                <p>{current.setup}.{current.models.length ? ' You can browse its models below.' : ''}</p>
                <button type="button" className="btn btn-primary" onClick={() => { setOpen(false); onOpenSettings() }}>Open Settings</button>
              </div>
            )}
            {current?.error && <p className="picker-note picker-note-error">{current.error}</p>}

            <ul className="picker-list" aria-label={current ? `${current.name} models` : 'Models'}>
              {/* Providers like fal and Replicate run any model id, not just the listed ones. */}
              {current?.any && query.trim() && !current.models.some((m) => m.id === query.trim()) && (
                <li>
                  <button type="button" className="picker-row" disabled={!current.configured} onClick={() => pick({ id: query.trim() })}>
                    <span className="picker-row-name">Use “{query.trim()}”</span>
                    <span className="picker-row-id">Any {current.name} model id</span>
                  </button>
                </li>
              )}
              {matches.slice(0, MAX_ROWS).map((m) => {
                const selected = selection?.provider === current.id && selection?.model === m.id
                return (
                  <li key={m.id}>
                    <button type="button" className="picker-row" aria-current={selected || undefined}
                      disabled={!current.configured} onClick={() => pick(m)} title={m.id}>
                      <span className="picker-row-name">{m.name}</span>
                      {m.name !== m.id && <span className="picker-row-id">{m.id}</span>}
                      {selected && <CheckIcon className="picker-row-check" />}
                    </button>
                  </li>
                )
              })}
            </ul>
            {current && !current.error && current.configured && !current.models.length && <p className="picker-note">No models found.</p>}
            {query && !current?.any && current?.models.length > 0 && !matches.length && <p className="picker-note">No models match “{query}”.</p>}
            {matches.length > MAX_ROWS && <p className="picker-note">Showing {MAX_ROWS} of {matches.length}. Type to narrow the list.</p>}
          </div>
        </div>
      )}
    </div>
  )
}

export default ModelPicker
