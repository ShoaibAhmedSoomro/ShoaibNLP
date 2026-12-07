import express from 'express'
import cors from 'cors'
import { PROVIDERS, ProviderError, credentials, findProvider, listModelsCached, serverReady } from './providers.js'
import { runAgent } from './agent.js'
import { KINDS, MediaError, checkDownload, findMedia, mediaCatalog, parseGenerate } from './media.js'

const env = process.env
// Deployed (Vercel) = a public app where every visitor brings their own keys. Local = your own computer.
const LOCAL = !env.VERCEL
const { PORT = 3080, HOST = '127.0.0.1', CLIENT_ORIGIN = 'http://localhost:5173,http://localhost:4173' } = env
const ORIGINS = CLIENT_ORIGIN.split(',').map((o) => o.trim())
// Upper bound on each model turn. Reasoning models spend tokens before answering, so very low caps return empty replies.
const MAX_TOKENS = Number(env.MAX_TOKENS) || 1024
// Deployed runs are cheaper to abuse, so they get tighter caps (Vercel Hobby also stops functions at 300 s).
const MAX_STEPS = Math.min(Number(env.MAX_STEPS) || (LOCAL ? 12 : 8), 30)
const RUN_LIMIT_MS = (LOCAL ? 300 : 240) * 1000
// shortcut: the client resends the whole chat, so long chats hit this cap; trim old turns client-side if that bites.
const MAX_CHARS = 300_000 // room for attached text files
const MAX_IMAGES = 20
const MAX_IMAGE_CHARS = 3_000_000 // with skills, keeps the request under the 4 MB body limit
const IMAGE_URI = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/
const MAX_MESSAGES = 200
const LOOPBACK = /^(127\.|::1$|localhost$)/
// Local browser: on while the server is local-only; BROWSER_TOOL=on forces it, =off disables. Never launched when deployed.
const LOCAL_BROWSER = LOCAL && (env.BROWSER_TOOL === 'on' || (env.BROWSER_TOOL !== 'off' && LOOPBACK.test(HOST)))

const SKILL_NAME = /^[a-z0-9-]{1,64}(?::[a-z0-9-]{1,64})?$/
const MAX_SKILLS = 40

const app = express()
app.disable('x-powered-by')
// Local: refuse other Host names, so a DNS-rebinding page can't talk to this server as if it were same-origin.
if (LOCAL) app.use((req, res, next) => (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '') ? next() : res.status(403).end()))
app.use(cors({ origin: ORIGINS }))
// Refuse cross-site writes: an Origin must be ours (listed, or this same host). Requests without Origin are non-browser tools.
app.use((req, res, next) => {
    if (req.method !== 'POST') return next()
    const origin = req.headers.origin
    const sameHost = () => {
        try {
            return new URL(origin).host === req.headers.host
        } catch {
            return false // "null" and other opaque origins
        }
    }
    if (origin && !ORIGINS.includes(origin) && !sameHost()) return res.status(403).json({ error: 'cross-site request refused' })
    if (!req.is('application/json')) return res.status(415).json({ error: 'send JSON' })
    next()
})
// Below Vercel's 4.5 MB request cap; skills with supporting files are the big part. Parse errors answer in JSON.
app.use(express.json({ limit: '4mb' }))
app.use((err, req, res, next) => (err?.type ? res.status(err.status || 400).json({ error: err.type === 'entity.too.large' ? 'The request is too large: turn off some skills or plugins in Settings.' : 'The request body is not valid JSON.' }) : next(err)))

const api = express.Router()

// Health check (also at / for the local smoke test).
const health = (req, res) => res.send('Hey There I am ShoaibNLP and I Have Been Created by Shoaib Ahmed Soomro')
if (LOCAL) app.get('/', health) // on Vercel, / is the app's index.html
api.get('/health', health)

// What the server offers. Never includes keys; only whether the server itself can serve a provider (local mode).
api.get('/providers', (req, res) => {
    res.json({
        mode: LOCAL ? 'local' : 'deployed',
        providers: PROVIDERS.filter((p) => LOCAL || !p.localOnly).map((p) => ({
            id: p.id, name: p.name, keyUrl: p.keyUrl, custom: Boolean(p.custom), localOnly: Boolean(p.localOnly),
            publicModels: Boolean(p.publicModels), serverReady: serverReady(p, env, LOCAL),
        })),
        tools: {
            browser: LOCAL_BROWSER ? 'local' : 'remote', // remote = needs the visitor's Browserless token
            serverSearch: LOCAL && Boolean(env.TAVILY_API_KEY || env.BRAVE_API_KEY),
        },
    })
})

const str = (v, max) => (typeof v === 'string' && v.length <= max ? v.trim() : undefined)

// Checks a key by listing the provider's chat models with it. Body: { provider, apiKey?, baseUrl?, refresh? }.
api.post('/models', async (req, res) => {
    const p = findProvider(req.body?.provider)
    if (!p || (!LOCAL && p.localOnly)) return res.status(400).json({ error: 'unknown provider' })
    try {
        const apiKey = str(req.body.apiKey, 500)
        const cred = await credentials(p, { apiKey, baseUrl: str(req.body.baseUrl, 500) }, env, LOCAL)
        const cacheable = !apiKey && !p.custom // keyless: public lists and local env-key lists only
        res.json({ models: await listModelsCached(p, cred, { refresh: req.body.refresh === true, cacheable }) })
    } catch (e) {
        res.status(e.status === 400 ? 400 : 502).json({ error: e instanceof ProviderError || e.status === 400 ? e.message : 'Could not reach the provider.' })
    }
})

// Validates skills sent by the client: name pattern, sizes and count.
function parseSkills(list) {
    if (list === undefined) return []
    if (!Array.isArray(list) || list.length > MAX_SKILLS) return null
    const out = []
    for (const s of list) {
        if (!s || !SKILL_NAME.test(s.name) || typeof s.body !== 'string' || s.body.length > 60000) return null
        const files = s.files && typeof s.files === 'object' ? Object.entries(s.files).slice(0, 10) : []
        if (files.some(([k, v]) => typeof v !== 'string' || v.length > 20000 || k.length > 200)) return null
        out.push({ name: s.name, description: String(s.description ?? '').slice(0, 1536), body: s.body, files: Object.fromEntries(files) })
    }
    return out
}

// Validates a chat request. Returns { error } or the parsed request.
export function parseChatRequest(body) {
    const messages = Array.isArray(body?.messages)
        ? body.messages
        : typeof body?.message === 'string' ? [{ role: 'user', content: body.message }] : null
    if (!messages?.length || messages.length > MAX_MESSAGES) return { error: 'messages must be a non-empty list' }
    const ok = messages.every((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string'
        && (m.content.trim() || (m.role === 'user' && m.images?.length)))
    if (!ok) return { error: 'each message needs role user or assistant and non-empty text' }
    const images = messages.flatMap((m) => (Array.isArray(m.images) ? m.images : []))
    if (messages.some((m) => m.images !== undefined && (m.role !== 'user' || !Array.isArray(m.images))) || images.length > MAX_IMAGES
        || !images.every((u) => typeof u === 'string' && IMAGE_URI.test(u)) || images.reduce((n, u) => n + u.length, 0) > MAX_IMAGE_CHARS)
        return { error: `images must be PNG, JPEG, WebP or GIF data URLs on user messages, at most ${MAX_IMAGES} and 3 MB in all` }
    if (messages.at(-1).role !== 'user') return { error: 'the last message must be from the user' }
    if (messages.reduce((n, m) => n + m.content.length, 0) > MAX_CHARS) return { error: `conversation is over ${MAX_CHARS} characters; start a new chat` }

    const provider = findProvider(body.provider ?? 'openai')
    if (!provider || (!LOCAL && provider.localOnly)) return { error: 'unknown provider' }
    const model = body.model ?? (provider.id === 'openai' ? env.OPENAI_MODEL || 'gpt-4o-mini' : null)
    if (typeof model !== 'string' || !/^[\w.:/@+-]{1,200}$/.test(model)) return { error: 'invalid model' }
    const skills = parseSkills(body.skills)
    if (!skills) return { error: `skills must be up to ${MAX_SKILLS}, each with a valid name and a body up to 60,000 characters` }
    const tk = body.toolKeys ?? {}
    const toolKeys = {
        tavily: str(tk.tavily, 500) || (LOCAL ? env.TAVILY_API_KEY : undefined),
        brave: str(tk.brave, 500) || (LOCAL ? env.BRAVE_API_KEY : undefined),
        browserless: str(tk.browserless, 500) || (LOCAL ? env.BROWSERLESS_TOKEN : undefined),
    }
    return {
        provider, model, skills, toolKeys,
        apiKey: str(body.apiKey, 500), baseUrl: str(body.baseUrl, 500),
        tools: body.tools !== false,
        messages: messages.map(({ role, content, images }) => (images?.length ? { role, content, images } : { role, content })),
    }
}

// Chat. Streams NDJSON events: text, tool_start, tool_end, notice, then done or error.
// Bad requests get a plain JSON 400 before any streaming starts.
const chat = async (req, res) => {
    const parsed = parseChatRequest(req.body)
    if (parsed.error) return res.status(400).json({ error: parsed.error })
    const { provider, model, messages, tools, skills, toolKeys } = parsed
    let cred
    try {
        cred = await credentials(provider, parsed, env, LOCAL)
    } catch (e) {
        return res.status(400).json({ error: e.message })
    }
    if (!cred.key && !cred.baseUrl?.length) return res.status(400).json({ error: `${provider.name} isn't set up.` })
    if (!cred.key && !provider.custom && !provider.localOnly) return res.status(400).json({ error: `Add your ${provider.name} API key in Settings.` })
    const browser = LOCAL_BROWSER ? 'local' : toolKeys.browserless ? 'remote' : false

    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' })
    const stop = new AbortController()
    res.on('close', () => !res.writableFinished && stop.abort()) // client pressed Stop or went away
    let timedOut = false
    const limit = setTimeout(() => {
        timedOut = true
        stop.abort()
    }, RUN_LIMIT_MS)
    const emit = (event) => !res.writableEnded && res.write(`${JSON.stringify(event)}\n`)

    try {
        const text = await runAgent({ provider, cred, model, messages, maxTokens: MAX_TOKENS, useTools: tools, browser, toolKeys, skills, env,
            maxSteps: MAX_STEPS, signal: stop.signal, emit })
        if (!text.trim()) emit({ type: 'error', message: `${model} returned an empty reply. Try again or pick another model.` })
        else emit({ type: 'done', provider: provider.id, model })
    } catch (e) {
        if (timedOut) emit({ type: 'error', message: `Stopped: the reply took longer than ${RUN_LIMIT_MS / 60000} minutes.` })
        else if (!stop.signal.aborted) {
            console.error(`[${provider.id}] ${model}:`, e.message) // never log request bodies: they carry keys
            const safe = e instanceof ProviderError || e.status === 422 || /^The reply was cut off/.test(e.message)
            emit({ type: 'error', message: safe ? e.message : 'The AI service request failed.' })
        }
    } finally {
        clearTimeout(limit)
        res.end()
    }
}
api.post('/chat', chat)

// ---------- Media generation (image, video, audio, 3D) ----------
const mediaKey = (body) => (typeof body?.apiKey === 'string' && body.apiKey.length <= 500 ? body.apiKey.trim() : '')
const mediaFail = (res, e) => {
    if (!(e instanceof MediaError)) console.error('[media]', e.message) // never log bodies: they carry keys
    res.status(e instanceof MediaError ? e.status : 502).json({ error: e instanceof MediaError ? e.message : 'The media provider request failed.' })
}

api.get('/media', (req, res) => res.json(mediaCatalog()))

// Starts a generation. Fast providers answer with { assets }; slow ones with { job } for /media/status.
api.post('/media/generate', async (req, res) => {
    const g = parseGenerate(req.body)
    if (g.error) return res.status(400).json({ error: g.error })
    try {
        const out = await g.p.run({ key: g.apiKey, model: g.model, prompt: g.prompt, options: g.options, image: g.image })
        if (out.job) return res.json({ job: { ...out.job, kind: g.kind, provider: g.p.id } })
        if (!out.assets?.length) return res.status(502).json({ error: `${g.p.name} returned no media.` })
        res.json({ assets: out.assets })
    } catch (e) {
        mediaFail(res, e)
    }
})

api.post('/media/status', async (req, res) => {
    const job = req.body?.job
    const p = findMedia(job?.kind, job?.provider)
    if (!p?.poll) return res.status(400).json({ error: 'unknown job' })
    const key = mediaKey(req.body)
    if (!key) return res.status(400).json({ error: `Add your ${p.name} key in Settings.` })
    try {
        res.json(await p.poll({ key, job }))
    } catch (e) {
        mediaFail(res, e)
    }
})

// Checks a media key where the provider has a free endpoint for it.
api.post('/media/verify', async (req, res) => {
    const p = KINDS.map((k) => findMedia(k, req.body?.provider)).find(Boolean)
    const key = mediaKey(req.body)
    if (!p || !key) return res.status(400).json({ error: 'provider and key are required' })
    if (!p.verify) return res.json({ verified: false })
    try {
        await p.verify(key)
        res.json({ verified: true })
    } catch (e) {
        mediaFail(res, e)
    }
})

api.post('/media/voices', async (req, res) => {
    const p = findMedia('audio', req.body?.provider)
    const key = mediaKey(req.body)
    if (typeof p?.voices !== 'function' || !key) return res.status(400).json({ error: 'provider and key are required' })
    try {
        res.json({ voices: await p.voices(key) })
    } catch (e) {
        mediaFail(res, e)
    }
})

// Streams a generated file the browser can't fetch itself (Replicate needs the key; Tripo links expire in minutes).
api.post('/media/download', async (req, res) => {
    const { provider, url } = req.body ?? {}
    try {
        await checkDownload(provider, url)
        const auth = provider === 'replicate' && mediaKey(req.body) ? { Authorization: `Bearer ${mediaKey(req.body)}` } : {}
        const upstream = await fetch(url, { headers: auth, redirect: 'error', signal: AbortSignal.timeout(120_000) }).catch(() => null)
        if (!upstream?.ok) throw new MediaError('The file could not be downloaded (it may have expired).')
        const size = Number(upstream.headers.get('content-length') || 0)
        if (size > 100 * 1024 * 1024) throw new MediaError('The file is larger than 100 MB.', 413)
        res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream')
        for await (const chunk of upstream.body) res.write(chunk)
        res.end()
    } catch (e) {
        if (res.headersSent) return res.end()
        mediaFail(res, e)
    }
})
app.post('/', chat) // older clients

app.use('/api', api)
export default app

if (LOCAL && process.argv[1]?.endsWith('index.js')) {
    app.listen(PORT, HOST, () => console.log(`ShoaibNLP server on http://${HOST}:${PORT} (local mode). Browser tool: ${LOCAL_BROWSER ? 'on' : 'off'}`))
}
