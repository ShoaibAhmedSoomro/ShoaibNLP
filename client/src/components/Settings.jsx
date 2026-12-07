import { useEffect, useRef, useState } from 'react'
import { fetchModels, verifyMediaKey } from '../api'
import { LIMITS, NAME, parseSkill, pluginsFromGitHub, pluginsFromZip, slug } from '../skills'
import { mask } from '../vault'
import {
  CheckIcon, CloseIcon, EditIcon, ExternalIcon, KeyIcon, LinkIcon, PlusIcon, PluginIcon, ProviderLogo, ServerIcon,
  ShieldIcon, SkillIcon, SpinnerIcon, ToolsIcon, TrashIcon, UploadIcon,
} from './Icons'

const TABS = [
  { id: 'providers', label: 'Providers', Icon: KeyIcon },
  { id: 'tools', label: 'Tools', Icon: ToolsIcon },
  { id: 'skills', label: 'Skills', Icon: SkillIcon },
  { id: 'plugins', label: 'Plugins', Icon: PluginIcon },
]

// Runs an async action with busy and error state for one form.
function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      return await fn()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}

const Switch = ({ checked, onChange, label }) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)}>
    <span className="switch-thumb" />
  </button>
)

// ---------- Providers ----------
function ProviderRow({ p, saved, onSave, onRemove }) {
  const [editing, setEditing] = useState(false)
  const [key, setKey] = useState('')
  const action = useAction()
  const connect = (e) => {
    e.preventDefault()
    action.run(async () => {
      const models = await fetchModels({ provider: p.id, apiKey: key.trim() })
      onSave({ key: key.trim(), models, checkedAt: Date.now() })
      setEditing(false)
      setKey('')
    })
  }
  const status = saved ? `Connected · ${saved.models.length} models · ${mask(saved.key)}` : p.serverReady ? 'Set up on this computer\'s server' : 'Not connected'
  return (
    <li className="set-row">
      <div className="set-row-main">
        <ProviderLogo id={p.id} size={20} />
        <div className="set-row-text">
          <span className="set-row-name">{p.name}</span>
          <span className="set-row-sub" data-ok={Boolean(saved || p.serverReady)}>{status}</span>
        </div>
        <div className="set-row-actions">
          {saved && <button type="button" className="btn-ghost" onClick={onRemove} aria-label={`Remove ${p.name} key`}><TrashIcon /></button>}
          {!editing && <button type="button" className="btn" onClick={() => setEditing(true)}>{saved ? 'Replace key' : 'Add key'}</button>}
        </div>
      </div>
      {editing && (
        <form className="set-form" onSubmit={connect}>
          <label className="field">
            <span>{p.name} API key</span>
            <input type="password" autoComplete="off" spellCheck="false" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste your key" autoFocus required />
          </label>
          <div className="set-form-actions">
            {p.keyUrl && <a className="link" href={p.keyUrl} target="_blank" rel="noopener noreferrer">Get a {p.name} key <ExternalIcon /></a>}
            <button type="button" className="btn-ghost" onClick={() => { setEditing(false); action.setError('') }}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={action.busy || !key.trim()}>
              {action.busy ? <SpinnerIcon className="spin" /> : <CheckIcon />} Connect
            </button>
          </div>
          {action.error && <p className="form-error" role="alert">{action.error}</p>}
        </form>
      )}
    </li>
  )
}

function CustomEndpoints({ vault, setVault }) {
  const [form, setForm] = useState(null)
  const action = useAction()
  const add = (e) => {
    e.preventDefault()
    action.run(async () => {
      const models = await fetchModels({ provider: 'custom', baseUrl: form.baseUrl.trim(), apiKey: form.key.trim() || undefined })
      const id = `${slug(form.name) || 'endpoint'}-${Math.random().toString(36).slice(2, 6)}`
      setVault((v) => ({ ...v, custom: [...v.custom, { id, name: form.name.trim(), baseUrl: form.baseUrl.trim(), key: form.key.trim(), models }] }))
      setForm(null)
    })
  }
  return (
    <section className="set-section">
      <h3>Custom endpoints</h3>
      <p className="set-hint">Any OpenAI-compatible server: LM Studio, vLLM, a company gateway. The base URL ends before <code>/chat/completions</code>.</p>
      <ul className="set-list">
        {vault.custom.map((c) => (
          <li key={c.id} className="set-row">
            <div className="set-row-main">
              <ServerIcon />
              <div className="set-row-text">
                <span className="set-row-name">{c.name}</span>
                <span className="set-row-sub" data-ok="true">{c.baseUrl} · {c.models.length} models{c.key ? ` · ${mask(c.key)}` : ''}</span>
              </div>
              <div className="set-row-actions">
                <button type="button" className="btn-ghost" aria-label={`Remove ${c.name}`} onClick={() => setVault((v) => ({ ...v, custom: v.custom.filter((x) => x.id !== c.id) }))}><TrashIcon /></button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {form ? (
        <form className="set-form" onSubmit={add}>
          <label className="field"><span>Name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="LM Studio" required maxLength={40} autoFocus /></label>
          <label className="field"><span>Base URL</span><input type="url" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder="https://example.com/v1" required /></label>
          <label className="field"><span>API key (optional)</span><input type="password" autoComplete="off" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} /></label>
          <div className="set-form-actions">
            <button type="button" className="btn-ghost" onClick={() => setForm(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={action.busy}>{action.busy ? <SpinnerIcon className="spin" /> : <CheckIcon />} Connect</button>
          </div>
          {action.error && <p className="form-error" role="alert">{action.error}</p>}
        </form>
      ) : (
        <button type="button" className="btn" onClick={() => setForm({ name: '', baseUrl: '', key: '' })}><PlusIcon /> Add endpoint</button>
      )}
    </section>
  )
}

function ProvidersTab({ catalog, mediaCatalog, vault, setVault }) {
  const providers = (catalog?.providers ?? []).filter((p) => !p.custom && !p.localOnly)
  return (
    <>
      <div className="set-notice">
        <ShieldIcon />
        <p>Your keys stay in this browser and are sent to the server only with your own requests. The server uses them for that request and stores nothing.</p>
      </div>
      <label className="set-toggle">
        <Switch checked={vault.remember} label="Remember keys on this device" onChange={(remember) => setVault((v) => ({ ...v, remember }))} />
        <span>Remember keys on this device <small>{vault.remember ? 'Kept after you close the browser.' : 'Forgotten when you close this tab.'}</small></span>
      </label>
      <ul className="set-list">
        {providers.map((p) => (
          <ProviderRow key={p.id} p={p} saved={vault.providers[p.id]}
            onSave={(entry) => setVault((v) => ({ ...v, providers: { ...v.providers, [p.id]: entry } }))}
            onRemove={() => setVault((v) => {
              const { [p.id]: _gone, ...rest } = v.providers
              return { ...v, providers: rest }
            })} />
        ))}
      </ul>
      <MediaProviders mediaCatalog={mediaCatalog} vault={vault} setVault={setVault} />
      <CustomEndpoints vault={vault} setVault={setVault} />
    </>
  )
}

// ---------- Tools ----------
const TOOL_KEYS = [
  { id: 'tavily', name: 'Tavily (web search)', url: 'https://app.tavily.com' },
  { id: 'brave', name: 'Brave Search (web search)', url: 'https://brave.com/search/api/' },
  { id: 'browserless', name: 'Browserless (hosted browser)', url: 'https://browserless.io/account/home' },
]

function ToolsTab({ catalog, vault, setVault }) {
  const [draft, setDraft] = useState({})
  const local = catalog?.tools.browser === 'local'
  return (
    <>
      <p className="set-hint">
        Date and time, the calculator, Wikipedia and reading web pages need no key.
        {local ? ' The browser tool uses the browser installed on this computer.' : ' Add a Browserless token to let the AI use a browser.'}
      </p>
      <ul className="set-list">
        {TOOL_KEYS.map((t) => {
          const saved = vault.tools[t.id]
          const editing = draft[t.id] !== undefined
          return (
            <li key={t.id} className="set-row">
              <div className="set-row-main">
                <ToolsIcon />
                <div className="set-row-text">
                  <span className="set-row-name">{t.name}</span>
                  <span className="set-row-sub" data-ok={Boolean(saved)}>{saved ? `Saved · ${mask(saved)}` : t.id === 'browserless' && local ? 'Optional here: the local browser is used' : 'Not set'}</span>
                </div>
                <div className="set-row-actions">
                  {saved && <button type="button" className="btn-ghost" aria-label={`Remove ${t.name} key`} onClick={() => setVault((v) => ({ ...v, tools: { ...v.tools, [t.id]: '' } }))}><TrashIcon /></button>}
                  {!editing && <button type="button" className="btn" onClick={() => setDraft({ ...draft, [t.id]: '' })}>{saved ? 'Replace' : 'Add key'}</button>}
                </div>
              </div>
              {editing && (
                <form className="set-form" onSubmit={(e) => {
                  e.preventDefault()
                  setVault((v) => ({ ...v, tools: { ...v.tools, [t.id]: draft[t.id].trim() } }))
                  const { [t.id]: _done, ...rest } = draft
                  setDraft(rest)
                }}>
                  <label className="field"><span>Key</span><input type="password" autoComplete="off" value={draft[t.id]} onChange={(e) => setDraft({ ...draft, [t.id]: e.target.value })} autoFocus required /></label>
                  <div className="set-form-actions">
                    <a className="link" href={t.url} target="_blank" rel="noopener noreferrer">Get a key <ExternalIcon /></a>
                    <button type="button" className="btn-ghost" onClick={() => { const { [t.id]: _x, ...rest } = draft; setDraft(rest) }}>Cancel</button>
                    <button type="submit" className="btn btn-primary"><CheckIcon /> Save</button>
                  </div>
                </form>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

// ---------- Media ----------
// Media-only providers (OpenAI, Gemini, xAI and Together share their chat key).
function MediaRow({ p, saved, onSave, onRemove }) {
  const [editing, setEditing] = useState(false)
  const [key, setKey] = useState('')
  const action = useAction()
  const save = (e) => {
    e.preventDefault()
    action.run(async () => {
      const { verified } = await verifyMediaKey(p.id, key.trim())
      onSave(key.trim(), verified)
      setEditing(false)
      setKey('')
    })
  }
  return (
    <li className="set-row">
      <div className="set-row-main">
        <ProviderLogo id={p.id} size={20} />
        <div className="set-row-text">
          <span className="set-row-name">{p.name}</span>
          <span className="set-row-sub" data-ok={Boolean(saved)}>{saved ? `Saved · ${mask(saved)}` : 'Not set'} · {p.kinds.join(', ')}</span>
        </div>
        <div className="set-row-actions">
          {saved && <button type="button" className="btn-ghost" onClick={onRemove} aria-label={`Remove ${p.name} key`}><TrashIcon /></button>}
          {!editing && <button type="button" className="btn" onClick={() => setEditing(true)}>{saved ? 'Replace key' : 'Add key'}</button>}
        </div>
      </div>
      {editing && (
        <form className="set-form" onSubmit={save}>
          <label className="field">
            <span>{p.name} API key</span>
            <input type="password" autoComplete="off" spellCheck="false" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste your key" autoFocus required />
          </label>
          <div className="set-form-actions">
            {p.keyUrl && <a className="link" href={p.keyUrl} target="_blank" rel="noopener noreferrer">Get a {p.name} key <ExternalIcon /></a>}
            <button type="button" className="btn-ghost" onClick={() => { setEditing(false); action.setError('') }}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={action.busy || !key.trim()}>{action.busy ? <SpinnerIcon className="spin" /> : <CheckIcon />} Save</button>
          </div>
          {!p.verifiable && <p className="set-hint">{p.name} has no free way to check a key, so it is checked on your first generation.</p>}
          {action.error && <p className="form-error" role="alert">{action.error}</p>}
        </form>
      )}
    </li>
  )
}

function MediaProviders({ mediaCatalog, vault, setVault }) {
  const list = Object.values(Object.entries(mediaCatalog ?? {}).reduce((acc, [kind, providers]) => {
    for (const p of providers) {
      if (p.shared) continue
      acc[p.id] ??= { ...p, kinds: [] }
      acc[p.id].kinds.push(kind === '3d' ? '3D' : kind)
      acc[p.id].verifiable ||= p.verifiable
    }
    return acc
  }, {}))
  if (!list.length) return null
  return (
    <section className="set-section">
      <h3>Image, video, audio and 3D</h3>
      <p className="set-hint">For the Create studio. OpenAI, Google Gemini, xAI and Together AI use their key above. fal and Replicate run thousands of models with one key each.</p>
      <ul className="set-list">
        {list.map((p) => (
          <MediaRow key={p.id} p={p} saved={vault.media?.[p.id]}
            onSave={(key) => setVault((v) => ({ ...v, media: { ...v.media, [p.id]: key } }))}
            onRemove={() => setVault((v) => {
              const { [p.id]: _gone, ...rest } = v.media ?? {}
              return { ...v, media: rest }
            })} />
        ))}
      </ul>
    </section>
  )
}

// ---------- Skills ----------
function SkillEditor({ initial, taken, onSave, onCancel }) {
  const [s, setS] = useState(initial ?? { name: '', description: '', body: '' })
  const [error, setError] = useState('')
  const save = (e) => {
    e.preventDefault()
    const name = slug(s.name)
    if (!NAME.test(name)) return setError('Use letters, numbers and dashes for the name.')
    if (name !== initial?.name && taken.includes(name)) return setError(`A skill named "${name}" already exists.`)
    if (!s.body.trim()) return setError('Write the instructions the AI should follow.')
    onSave({ ...initial, name, description: s.description.trim().slice(0, LIMITS.description), body: s.body.trim(), enabled: initial?.enabled ?? true, files: initial?.files ?? {} })
  }
  return (
    <form className="set-form" onSubmit={save}>
      <label className="field"><span>Name (used as /name)</span><input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} placeholder="code-review" required maxLength={64} autoFocus /></label>
      <label className="field"><span>When to use it</span><input value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} placeholder="Review code for bugs and risky changes" maxLength={LIMITS.description} /></label>
      <label className="field"><span>Instructions</span><textarea rows={8} value={s.body} onChange={(e) => setS({ ...s, body: e.target.value })} maxLength={LIMITS.body} placeholder="Markdown instructions the AI follows when this skill is used." /></label>
      <div className="set-form-actions">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn-primary"><CheckIcon /> Save skill</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  )
}

function SkillsTab({ skills, setSkills }) {
  const [editing, setEditing] = useState(null) // null | 'new' | skill name
  const [error, setError] = useState('')
  const fileRef = useRef(null)
  const names = skills.map((s) => s.name)
  const importFile = async (file) => {
    setError('')
    try {
      const skill = parseSkill(await file.text(), file.name.replace(/\.md$/i, '').replace(/^skill$/i, 'imported-skill'))
      if (names.includes(skill.name)) throw new Error(`A skill named "${skill.name}" already exists.`)
      setSkills((list) => [...list, { ...skill, enabled: true, files: {} }])
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <>
      <p className="set-hint">Skills are instructions the AI loads when a task matches their description, like Claude Code skills. Type <code>/name</code> in a message to use one directly.</p>
      <div className="set-bar">
        <button type="button" className="btn" onClick={() => setEditing('new')}><PlusIcon /> New skill</button>
        <button type="button" className="btn" onClick={() => fileRef.current.click()}><UploadIcon /> Import SKILL.md</button>
        <input ref={fileRef} type="file" accept=".md,text/markdown" hidden onChange={(e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = '' }} />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {editing === 'new' && <SkillEditor taken={names} onCancel={() => setEditing(null)} onSave={(s) => { setSkills((list) => [...list, s]); setEditing(null) }} />}
      <ul className="set-list">
        {skills.length === 0 && editing !== 'new' && <li className="set-empty">No skills yet. Create one, import a SKILL.md, or install a plugin.</li>}
        {skills.map((s) => (
          <li key={s.name} className="set-row">
            {editing === s.name ? (
              <SkillEditor initial={s} taken={names} onCancel={() => setEditing(null)}
                onSave={(next) => { setSkills((list) => list.map((x) => (x.name === s.name ? next : x))); setEditing(null) }} />
            ) : (
              <div className="set-row-main">
                <SkillIcon />
                <div className="set-row-text">
                  <span className="set-row-name">/{s.name}</span>
                  <span className="set-row-sub">{s.description || 'No description'}</span>
                </div>
                <div className="set-row-actions">
                  <Switch checked={s.enabled !== false} label={`Use ${s.name}`} onChange={(on) => setSkills((list) => list.map((x) => (x.name === s.name ? { ...x, enabled: on } : x)))} />
                  <button type="button" className="btn-ghost" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s.name)}><EditIcon /></button>
                  <button type="button" className="btn-ghost" aria-label={`Delete ${s.name}`} onClick={() => setSkills((list) => list.filter((x) => x.name !== s.name))}><TrashIcon /></button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}

// ---------- Plugins ----------
function PluginsTab({ plugins, setPlugins }) {
  const [url, setUrl] = useState('')
  const [found, setFound] = useState(null)
  const [open, setOpen] = useState(null)
  const action = useAction()
  const zipRef = useRef(null)
  const install = (p) => {
    setPlugins((list) => [...list.filter((x) => x.name !== p.name), { ...p, enabled: true, installedAt: Date.now() }])
    setFound((f) => f?.filter((x) => x !== p))
  }
  return (
    <>
      <p className="set-hint">Install Claude Code plugins from GitHub or a .zip. Their skills and slash commands become skills here (named <code>plugin:skill</code>). Hooks, agents, MCP servers and scripts are not run.</p>
      <form className="set-bar" onSubmit={(e) => { e.preventDefault(); action.run(async () => setFound(await pluginsFromGitHub(url))) }}>
        <label className="field field-inline">
          <span className="sr-only">GitHub URL</span>
          <LinkIcon />
          <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/owner/repo" required />
        </label>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>{action.busy ? <SpinnerIcon className="spin" /> : null} Find plugins</button>
        <button type="button" className="btn" onClick={() => zipRef.current.click()}><UploadIcon /> Upload .zip</button>
        <input ref={zipRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) action.run(async () => setFound(await pluginsFromZip(f))) }} />
      </form>
      {action.error && <p className="form-error" role="alert">{action.error}</p>}
      {found?.length > 0 && (
        <section className="set-section">
          <h3>Found</h3>
          <ul className="set-list">
            {found.map((p) => (
              <li key={p.name} className="set-row">
                <div className="set-row-main">
                  <PluginIcon />
                  <div className="set-row-text">
                    <span className="set-row-name">{p.name}{p.version && <small> v{p.version}</small>}</span>
                    <span className="set-row-sub">{p.description || 'No description'} · {p.skills.length} skills{p.unsupported.length ? ` · not supported: ${p.unsupported.join(', ')}` : ''}</span>
                  </div>
                  <div className="set-row-actions">
                    <button type="button" className="btn btn-primary" onClick={() => install(p)} disabled={!p.skills.length}
                      title={p.skills.length ? undefined : 'This plugin only has parts ShoaibNLP cannot run'}>
                      {!p.skills.length ? 'No skills' : plugins.some((x) => x.name === p.name) ? 'Update' : 'Install'}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="set-section">
        <h3>Installed</h3>
        <ul className="set-list">
          {plugins.length === 0 && <li className="set-empty">No plugins installed.</li>}
          {plugins.map((p) => (
            <li key={p.name} className="set-row">
              <div className="set-row-main">
                <PluginIcon />
                <button type="button" className="set-row-text set-row-button" aria-expanded={open === p.name} onClick={() => setOpen(open === p.name ? null : p.name)}>
                  <span className="set-row-name">{p.name}{p.version && <small> v{p.version}</small>}</span>
                  <span className="set-row-sub">{p.description || 'No description'} · {p.skills.length} skills</span>
                </button>
                <div className="set-row-actions">
                  <Switch checked={p.enabled !== false} label={`Use ${p.name}`} onChange={(on) => setPlugins((list) => list.map((x) => (x.name === p.name ? { ...x, enabled: on } : x)))} />
                  <button type="button" className="btn-ghost" aria-label={`Uninstall ${p.name}`} onClick={() => setPlugins((list) => list.filter((x) => x.name !== p.name))}><TrashIcon /></button>
                </div>
              </div>
              {open === p.name && (
                <ul className="set-sublist">
                  {p.skills.map((s) => (
                    <li key={s.name}>
                      <span><code>/{p.name}:{s.name}</code> {s.description}</span>
                      <Switch checked={s.enabled !== false} label={`Use ${s.name}`}
                        onChange={(on) => setPlugins((list) => list.map((x) => (x.name === p.name ? { ...x, skills: x.skills.map((y) => (y.name === s.name ? { ...y, enabled: on } : y)) } : x)))} />
                    </li>
                  ))}
                  {p.source && <li className="set-row-sub">From {p.source}</li>}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

const Settings = ({ open, tab, onTab, onClose, catalog, mediaCatalog, vault, setVault, skills, setSkills, plugins, setPlugins }) => {
  const ref = useRef(null)
  useEffect(() => {
    const d = ref.current
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className="settings" aria-labelledby="settings-title" onClose={onClose} onCancel={onClose}>
      <header className="settings-head">
        <h2 id="settings-title">Settings</h2>
        <button type="button" className="icon-btn" aria-label="Close settings" onClick={onClose}><CloseIcon /></button>
      </header>
      <div className="settings-body">
        <nav className="settings-tabs" role="tablist" aria-label="Settings sections">
          {TABS.map(({ id, label, Icon }) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className="settings-tab" onClick={() => onTab(id)}>
              <Icon /> {label}
            </button>
          ))}
        </nav>
        <div className="settings-panel" role="tabpanel">
          {open && tab === 'providers' && <ProvidersTab catalog={catalog} mediaCatalog={mediaCatalog} vault={vault} setVault={setVault} />}
          {open && tab === 'tools' && <ToolsTab catalog={catalog} vault={vault} setVault={setVault} />}
          {open && tab === 'skills' && <SkillsTab skills={skills} setSkills={setSkills} />}
          {open && tab === 'plugins' && <PluginsTab plugins={plugins} setPlugins={setPlugins} />}
        </div>
      </div>
    </dialog>
  )
}

export default Settings
