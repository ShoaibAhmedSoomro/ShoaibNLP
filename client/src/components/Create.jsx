import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { downloadMedia, generateMedia, mediaStatus, mediaVoices } from '../api'
import { blobFromBase64, deleteItem, extFor, listItems, newItem, putItem } from '../gallery'
import ModelPicker from './ModelPicker'
import {
  AddImageIcon, AlertIcon, AudioIcon, CloseIcon, CreateIcon, DownloadIcon, ImageIcon, ModelIcon, ProviderLogo,
  RetryIcon, SpinnerIcon, TrashIcon, VideoIcon,
} from './Icons'

const Model3D = lazy(() => import('./Model3D'))

const KINDS = [
  { id: 'image', label: 'Image', Icon: ImageIcon, placeholder: 'A lighthouse on a cliff at dawn, watercolour' },
  { id: 'video', label: 'Video', Icon: VideoIcon, placeholder: 'A slow drone shot over misty mountains at sunrise' },
  { id: 'audio', label: 'Audio', Icon: AudioIcon, placeholder: 'Text to speak, or describe a sound or a song' },
  { id: '3d', label: '3D', Icon: ModelIcon, placeholder: 'A low-poly wooden treasure chest' },
]
const POLL_MS = 3000
const MAX_IMAGE = 3 * 1024 * 1024 // stays under the server's request limit once base64-encoded

// The key for a media provider: chat providers share their Settings key; media-only ones have their own.
export const mediaKeyFor = (vault, p) => (p.shared ? vault.providers[p.id]?.key : vault.media?.[p.id]) || ''

// Turns a provider asset into something storable: base64 and proxied files become Blobs; public URLs are fetched
// into Blobs when the host allows it, otherwise kept as links (they may expire).
async function materialize(asset, provider, key) {
  if (asset.data) return { type: asset.type, mime: asset.mime, blob: blobFromBase64(asset.data, asset.mime) }
  if (asset.proxy) return { type: asset.type, mime: asset.mime, blob: await downloadMedia(asset.proxy, asset.url, key) }
  try {
    const res = await fetch(asset.url)
    if (res.ok) return { type: asset.type, mime: res.headers.get('content-type') || asset.mime, blob: await res.blob() }
  } catch {
    // the provider's file host doesn't allow browser downloads: keep the link
  }
  return { type: asset.type, mime: asset.mime, url: asset.url, expires: asset.expires }
}

// Created and revoked in the same effect, so a remount (React dev double-mount, tab switches) never uses a revoked URL.
function useObjectUrl(asset) {
  const [url, setUrl] = useState(asset.blob ? null : asset.url)
  useEffect(() => {
    if (!asset.blob) return setUrl(asset.url)
    const u = URL.createObjectURL(asset.blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [asset])
  return url
}

function MediaView({ asset, alt }) {
  const src = useObjectUrl(asset)
  if (!src) return <div className="media-3d-loading" />
  if (asset.type === 'image') return <img className="media-img" src={src} alt={alt} loading="lazy" />
  if (asset.type === 'video') return <video className="media-video" src={src} controls playsInline preload="metadata" />
  if (asset.type === 'audio') return <audio className="media-audio" src={src} controls preload="metadata" />
  return (
    <Suspense fallback={<div className="media-3d-loading"><SpinnerIcon className="spin" /> Loading 3D viewer…</div>}>
      <Model3D src={src} alt={alt} />
    </Suspense>
  )
}

function Download({ asset, name }) {
  const src = useObjectUrl(asset)
  return (
    <a className="btn-ghost" href={src} download={asset.blob ? `${name}.${extFor(asset)}` : undefined} target={asset.blob ? undefined : '_blank'} rel="noopener noreferrer" aria-label="Download">
      <DownloadIcon />
    </a>
  )
}

function ItemCard({ item, providerName, onDelete, onRetry }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (item.status !== 'running') return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [item.status])
  const seconds = Math.round(((item.status === 'running' ? now : item.finishedAt ?? now) - item.createdAt) / 1000)
  const Kind = KINDS.find((k) => k.id === item.kind)?.Icon ?? ImageIcon
  const name = `shoaibnlp-${item.kind}-${item.id}`
  return (
    <li className="media-card" data-status={item.status}>
      <div className="media-body">
        {item.status === 'done' && item.assets.map((a, i) => <MediaView key={i} asset={a} alt={item.prompt || `${item.kind} result`} />)}
        {item.status === 'running' && (
          <div className="media-pending" role="status">
            <SpinnerIcon className="spin" />
            <span>{item.detail || 'Starting'}</span>
            {item.progress != null && <span className="media-progress" style={{ '--p': `${item.progress}%` }} aria-hidden="true" />}
          </div>
        )}
        {item.status === 'failed' && <div className="media-failed" role="alert"><AlertIcon /><span>{item.error}</span></div>}
      </div>
      <div className="media-meta">
        <span className="media-kind"><Kind /></span>
        <div className="media-meta-text">
          <span className="media-prompt" title={item.prompt}>{item.prompt || 'From an image'}</span>
          <span className="media-sub"><ProviderLogo id={item.provider} size={12} /> {providerName} · {item.model} · <span className="num">{seconds}s</span>
            {item.assets.some((a) => a.url && !a.blob) && <> · link{item.assets[0]?.expires ? ` expires in ${item.assets[0].expires}` : ' may expire'}</>}
          </span>
        </div>
        <div className="media-actions">
          {item.status === 'done' && item.assets.slice(0, 1).map((a, i) => <Download key={i} asset={a} name={name} />)}
          {item.status === 'failed' && <button type="button" className="btn-ghost" aria-label="Try again" onClick={() => onRetry(item)}><RetryIcon /></button>}
          <button type="button" className="btn-ghost" aria-label="Delete" onClick={() => onDelete(item)}><TrashIcon /></button>
        </div>
      </div>
    </li>
  )
}

const Create = ({ catalog, catalogError, vault, onOpenSettings }) => {
  const [kind, setKind] = useState('image')
  const [picks, setPicks] = useState({}) // kind -> { provider, model }
  const [prompt, setPrompt] = useState('')
  const [options, setOptions] = useState({ aspect: '1:1', count: 1, duration: 5, seconds: 10, voice: '' })
  const [image, setImage] = useState(null) // { data, name }
  const [items, setItems] = useState([])
  const [error, setError] = useState('')
  const [voices, setVoices] = useState(null)
  const fileRef = useRef(null)
  const itemsRef = useRef(items)
  itemsRef.current = items

  const providers = catalog?.[kind] ?? []
  const ready = providers.filter((p) => mediaKeyFor(vault, p))
  const pick = picks[kind]
  const provider = providers.find((p) => p.id === pick?.provider) ?? ready[0] ?? providers[0]
  const model = (pick?.provider === provider?.id ? pick.model : provider?.models[0]?.id) ?? ''
  const key = provider ? mediaKeyFor(vault, provider) : ''
  const modelInfo = provider?.models.find((m) => m.id === model)
  // The chat's picker, fed with this kind's providers: same logos, key flags and "Open Settings" flow.
  const pickerProviders = providers.map((p) => ({
    id: p.id, name: p.name, models: p.models, any: p.any,
    configured: Boolean(mediaKeyFor(vault, p)), setup: `Add your ${p.name} key in Settings`,
  }))

  // ElevenLabs lists the voices on your own account.
  useEffect(() => {
    setVoices(null)
    if (!provider?.liveVoices || !key) return
    let alive = true
    mediaVoices(provider.id, key).then((v) => alive && setVoices(v), () => alive && setVoices([]))
    return () => { alive = false }
  }, [provider?.id, key])

  const save = (item) => {
    setItems((list) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list]))
    putItem(item)
  }

  const finish = async (item, assets, p, k) => {
    try {
      const stored = await Promise.all(assets.map((a) => materialize(a, p.id, k)))
      save({ ...item, status: 'done', assets: stored, job: undefined, detail: undefined, progress: undefined, finishedAt: Date.now() })
    } catch (e) {
      save({ ...item, status: 'failed', error: e.message, finishedAt: Date.now() })
    }
  }

  // Load the gallery once.
  useEffect(() => {
    listItems().then((list) => setItems(list.map((i) => ({ ...i, polling: false })))) // a poll in flight when the page closed must not stay stuck
  }, [])

  // Poll running jobs (also resumes after a reload). Slow providers (video, 3D) can take minutes.
  useEffect(() => {
    if (!catalog) return
    const t = setInterval(() => {
      for (const item of itemsRef.current.filter((i) => i.status === 'running' && i.job && !i.polling)) {
        const p = catalog[item.kind]?.find((x) => x.id === item.provider)
        const k = p && mediaKeyFor(vault, p)
        if (!k) continue
        item.polling = true
        mediaStatus(item.job, k).then((s) => {
          if (s.status === 'done') return finish(item, s.assets, p, k)
          if (s.status === 'failed') return save({ ...item, polling: false, status: 'failed', error: s.error, finishedAt: Date.now() })
          save({ ...item, polling: false, detail: s.detail, progress: s.progress })
        }, (e) => {
          // Keep polling through brief network trouble; give up after 30 minutes.
          if (Date.now() - item.createdAt > 30 * 60 * 1000) save({ ...item, polling: false, status: 'failed', error: e.message, finishedAt: Date.now() })
          else save({ ...item, polling: false, detail: 'Checking again…' })
        })
      }
    }, POLL_MS)
    return () => clearInterval(t)
  }, [catalog, vault]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (req) => {
    const p = catalog[req.kind]?.find((x) => x.id === req.provider)
    const k = p && mediaKeyFor(vault, p)
    const item = newItem(req)
    save(item)
    try {
      const out = await generateMedia({ ...req, image: req.image, apiKey: k })
      if (out.job) save({ ...item, job: out.job, detail: 'Queued' })
      else await finish(item, out.assets, p, k)
    } catch (e) {
      save({ ...item, status: 'failed', error: e.message, finishedAt: Date.now() })
    }
  }

  const submit = (e) => {
    e.preventDefault()
    setError('')
    if (!provider) return
    if (!key) return setError(`Add your ${provider.name} key in Settings first.`)
    if (provider.image === 'required' && !image) return setError(`${provider.name} makes 3D from an image: add one.`)
    run({ kind, provider: provider.id, model, prompt: prompt.trim(), options, image: image?.data })
  }

  const pickImage = (file) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return setError('Choose an image file.')
    if (file.size > MAX_IMAGE) return setError('Images must be under 3 MB.')
    const reader = new FileReader()
    reader.onload = () => setImage({ data: reader.result, name: file.name })
    reader.readAsDataURL(file)
  }

  const remove = (item) => {
    setItems((list) => list.filter((x) => x.id !== item.id))
    deleteItem(item.id)
  }

  const voiceList = voices ?? provider?.voices?.map((v) => ({ id: v, name: v }))
  const shown = items.filter((i) => i.kind === kind)

  return (
    <div className="create">
      <div className="create-inner">
        <div className="create-tabs" role="tablist" aria-label="What to create">
          {KINDS.map(({ id, label, Icon }) => (
            <button key={id} type="button" role="tab" aria-selected={kind === id} className="create-tab" onClick={() => { setKind(id); setImage(null); setError('') }}>
              <Icon /> {label}
            </button>
          ))}
        </div>

        {catalogError && <p className="form-error" role="alert">{catalogError.message}</p>}

        {provider && (
          <form className="create-form" onSubmit={submit}>
            <div className="field create-picker">
              <span>Provider and model</span>
              <ModelPicker providers={pickerProviders} selection={{ provider: provider.id, model }}
                selectionName={`${provider.name} · ${modelInfo?.name ?? model}`} state={key ? 'ready' : 'setup'}
                onSelect={(s) => setPicks({ ...picks, [kind]: s })} onOpenSettings={() => onOpenSettings('providers')} />
            </div>

            <label className="field">
              <span>{kind === 'audio' && (modelInfo?.mode ?? 'speech') === 'speech' ? 'Text to speak' : 'Prompt'}{kind === '3d' && provider.image ? ' (optional with an image)' : ''}</span>
              <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={4000}
                placeholder={KINDS.find((k) => k.id === kind).placeholder} required={!(kind === '3d' && image)} />
            </label>

            <div className="create-row create-options">
              {(kind === 'image' || kind === 'video') && (
                <label className="field"><span>Shape</span>
                  <select value={options.aspect} onChange={(e) => setOptions({ ...options, aspect: e.target.value })}>
                    <option value="1:1">Square</option><option value="16:9">Landscape 16:9</option><option value="9:16">Portrait 9:16</option>
                  </select>
                </label>
              )}
              {kind === 'image' && (
                <label className="field"><span>Images</span>
                  <select value={options.count} onChange={(e) => setOptions({ ...options, count: Number(e.target.value) })}>
                    {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              )}
              {kind === 'video' && (
                <label className="field"><span>Seconds</span>
                  <select value={options.duration} onChange={(e) => setOptions({ ...options, duration: Number(e.target.value) })}>
                    {[4, 5, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              )}
              {kind === 'audio' && voiceList?.length > 0 && (modelInfo?.mode ?? 'speech') === 'speech' && (
                <label className="field"><span>Voice</span>
                  <select value={options.voice} onChange={(e) => setOptions({ ...options, voice: e.target.value })}>
                    <option value="">Default</option>
                    {voiceList.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </label>
              )}
              {kind === 'audio' && (modelInfo?.mode === 'sfx' || modelInfo?.mode === 'music' || provider.any) && (
                <label className="field"><span>Length (seconds)</span>
                  <input type="number" min={1} max={modelInfo?.mode === 'sfx' ? 30 : 600} value={options.seconds} onChange={(e) => setOptions({ ...options, seconds: Number(e.target.value) })} />
                </label>
              )}
              {provider.image && (
                <div className="field">
                  <span>Input image{provider.image === 'required' ? '' : ' (optional)'}</span>
                  {image ? (
                    <div className="create-image">
                      <img src={image.data} alt="" />
                      <span>{image.name}</span>
                      <button type="button" className="btn-ghost" aria-label="Remove image" onClick={() => setImage(null)}><CloseIcon /></button>
                    </div>
                  ) : (
                    <button type="button" className="btn" onClick={() => fileRef.current.click()}><AddImageIcon /> Add image</button>
                  )}
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { pickImage(e.target.files[0]); e.target.value = '' }} />
                </div>
              )}
              <button type="submit" className="btn btn-primary create-go" disabled={!key || !model} title={key ? undefined : `Add your ${provider.name} key in Settings first`}><CreateIcon /> Generate</button>
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            {provider.async && <p className="set-hint">{provider.name} works in the background: you can leave this page; it carries on when you come back.</p>}
          </form>
        )}

        <ul className="media-grid" aria-label="Your creations">
          {shown.length === 0 && <li className="set-empty">Nothing here yet. Your {KINDS.find((k) => k.id === kind).label.toLowerCase()} creations appear here and stay on this device.</li>}
          {shown.map((item) => (
            <ItemCard key={item.id} item={item}
              providerName={catalog?.[item.kind]?.find((p) => p.id === item.provider)?.name ?? item.provider}
              onDelete={remove}
              onRetry={(it) => { remove(it); run({ kind: it.kind, provider: it.provider, model: it.model, prompt: it.prompt, options: it.options }) }} />
          ))}
        </ul>
      </div>
    </div>
  )
}

export default Create
