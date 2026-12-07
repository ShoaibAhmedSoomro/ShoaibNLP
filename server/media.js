// Media generation: image, video, audio and 3D, with the visitor's own keys.
// Each provider either returns assets right away ({ assets }) or a job the browser polls ({ job }).
// Job tokens come back from the browser, so every URL inside one is checked against the provider's own hosts.
// Request shapes follow each provider's docs as read on 2026-12-02; shut-down APIs (Sora, Veo 3.1 preview, Imagen) are left out.
import { checkUrl } from './tools.js'

export class MediaError extends Error {
    constructor(message, status = 502) {
        super(message)
        this.status = status
    }
}

const providerFail = (name, status) => new MediaError(`${name} ${({
    400: 'rejected the request (check the prompt and options)', 401: 'rejected the API key', 402: 'says you are out of credit',
    403: 'refused access (check your plan or key permissions)', 404: 'could not find that model', 422: 'rejected the request inputs',
    429: 'is rate limiting you',
})[status] || (status ? `failed (${status})` : 'could not be reached')}.`)

// fetch + status check, never echoing provider bodies (they can quote keys).
async function call(name, url, init) {
    const res = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(110_000) }).catch(() => null)
    if (!res?.ok) throw providerFail(name, res?.status)
    return res
}
const json = async (name, url, init) => (await call(name, url, init)).json()
const bytes = async (res) => Buffer.from(await res.arrayBuffer())
const b64asset = (type, mime, data) => ({ type, mime, data: typeof data === 'string' ? data : data.toString('base64') })
const urlAsset = (type, url, extra = {}) => ({ type, url, ...extra })

const ASPECT = { '1:1': [1024, 1024], '16:9': [1344, 768], '9:16': [768, 1344] }
const dataUriParts = (uri) => {
    const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(uri ?? '')
    return m ? { mime: m[1], buffer: Buffer.from(m[2], 'base64') } : null
}

// Pulls media URLs out of any aggregator (fal / Replicate) output shape.
export function findMediaUrls(output) {
    const out = []
    const walk = (v) => {
        if (typeof v === 'string' && /^https:\/\//.test(v)) out.push(v)
        else if (Array.isArray(v)) v.forEach(walk)
        else if (v && typeof v === 'object') {
            if (typeof v.url === 'string') out.push(v.url)
            else Object.values(v).forEach(walk)
        }
    }
    walk(output)
    return [...new Set(out)].slice(0, 8)
}
const typeFromUrl = (url, kind) =>
    /\.(glb|gltf|obj|ply|fbx)(\?|$)/i.test(url) ? '3d' : /\.(mp4|webm|mov)(\?|$)/i.test(url) ? 'video'
        : /\.(mp3|wav|ogg|flac|m4a)(\?|$)/i.test(url) ? 'audio' : /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url) ? 'image' : kind

// Allowed hosts for URLs that travel inside job tokens or through the download proxy.
const hostIn = (url, suffixes) => {
    try {
        const u = new URL(url)
        return u.protocol === 'https:' && suffixes.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`))
    } catch {
        return false
    }
}
export const DOWNLOAD_HOSTS = { replicate: ['replicate.delivery'], tripo: ['tripo3d.ai', 'tripo3d.com'] }

const ID = /^[\w.:/-]{1,200}$/
const needId = (id) => {
    if (typeof id !== 'string' || !ID.test(id)) throw new MediaError('The job id is not valid.', 400)
    return id
}

// ---------- providers ----------
// models: [{ id, name, mode? }]; any: accepts a typed model id; image: needs/accepts an input image.
// run({ key, model, prompt, options, image }) -> { assets } | { job }; poll({ key, job }) -> { status, assets?, error? }
const fal = (kind, models) => ({
    id: 'fal', name: 'fal', keyUrl: 'https://fal.ai/dashboard/keys', any: true, models,
    async run({ key, model, prompt, options, image }) {
        if (!ID.test(model)) throw new MediaError('Enter a fal model id like fal-ai/flux/schnell.', 400)
        const input = kind === '3d' ? { image_url: image } : { prompt, ...(image ? { image_url: image } : {}) }
        if (kind === 'audio' && options.seconds) input.seconds_total = options.seconds
        if (kind === 'image') input.num_images = options.count
        const r = await json('fal', `https://queue.fal.run/${model}`, {
            method: 'POST', headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(input),
        })
        return { job: { id: needId(r.request_id), statusUrl: r.status_url, responseUrl: r.response_url } }
    },
    async poll({ key, job }) {
        if (!hostIn(job.statusUrl, ['fal.run']) || !hostIn(job.responseUrl, ['fal.run'])) throw new MediaError('The job is not a fal job.', 400)
        const s = await json('fal', job.statusUrl, { headers: { Authorization: `Key ${key}` } })
        if (s.status !== 'COMPLETED') return { status: 'running', detail: s.status === 'IN_QUEUE' ? `In queue${s.queue_position != null ? ` (#${s.queue_position + 1})` : ''}` : 'Generating' }
        if (s.error) return { status: 'failed', error: `fal: ${String(s.error).slice(0, 200)}` }
        const r = await json('fal', job.responseUrl, { headers: { Authorization: `Key ${key}` } })
        const urls = findMediaUrls(r)
        return urls.length ? { status: 'done', assets: urls.map((u) => urlAsset(typeFromUrl(u, kind), u)) } : { status: 'failed', error: 'fal finished but returned no media.' }
    },
})

const replicate = (kind, models) => ({
    id: 'replicate', name: 'Replicate', keyUrl: 'https://replicate.com/account/api-tokens', any: true, models,
    verify: (key) => call('Replicate', 'https://api.replicate.com/v1/account', { headers: { Authorization: `Bearer ${key}` } }),
    async run({ key, model, prompt, options, image }) {
        if (!/^[\w.-]+\/[\w.-]+$/.test(model)) throw new MediaError('Enter a Replicate model like owner/name.', 400)
        const input = { prompt, ...(image ? { image } : {}), ...(kind === 'audio' && options.seconds ? { duration: options.seconds } : {}), ...(kind === 'image' && options.aspect ? { aspect_ratio: options.aspect } : {}) }
        const r = await json('Replicate', `https://api.replicate.com/v1/models/${model}/predictions`, {
            method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ input }),
        })
        return { job: { id: needId(r.id) } }
    },
    async poll({ key, job }) {
        const p = await json('Replicate', `https://api.replicate.com/v1/predictions/${needId(job.id)}`, { headers: { Authorization: `Bearer ${key}` } })
        if (p.status === 'failed' || p.status === 'canceled' || p.status === 'aborted') return { status: 'failed', error: `Replicate: ${String(p.error ?? p.status).slice(0, 200)}` }
        if (p.status !== 'succeeded') return { status: 'running', detail: p.status === 'starting' ? 'Starting' : 'Generating' }
        const urls = findMediaUrls(p.output)
        // Replicate file URLs need the key, so the browser fetches them through /api/media/download.
        return urls.length ? { status: 'done', assets: urls.map((u) => urlAsset(typeFromUrl(u, kind), u, { proxy: 'replicate' })) } : { status: 'failed', error: 'Replicate finished but returned no media.' }
    },
})

export const MEDIA = {
    image: [
        {
            id: 'openai', name: 'OpenAI', shared: true, models: [{ id: 'gpt-image-2.6-flare', name: 'GPT Image 2.6 Flare' }, { id: 'gpt-image-2.5-sunburst', name: 'GPT Image 2.5 Sunburst' }, { id: 'gpt-image-2', name: 'GPT Image 2' }],
            async run({ key, model, prompt, options }) {
                const size = { '1:1': '1024x1024', '16:9': '1536x1024', '9:16': '1024x1536' }[options.aspect] ?? '1024x1024'
                const r = await json('OpenAI', 'https://api.openai.com/v1/images/generations', {
                    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ model, prompt, n: options.count, size }),
                })
                return { assets: (r.data ?? []).filter((d) => d.b64_json).map((d) => b64asset('image', 'image/png', d.b64_json)) }
            },
        },
        {
            id: 'gemini', name: 'Google Gemini', shared: true, models: [{ id: 'gemini-nano-banana-2.1', name: 'Nano Banana 2.1' }, { id: 'gemini-3.1-flash-image', name: 'Gemini 3.1 Flash Image' }, { id: 'gemini-3-pro-image', name: 'Gemini 3 Pro Image' }],
            async run({ key, model, prompt, options }) {
                const r = await json('Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/interactions', {
                    method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
                    body: JSON.stringify({ model, input: prompt, response_format: { type: 'image', aspect_ratio: options.aspect } }),
                })
                const images = [r.output_image, ...(r.steps ?? []).flatMap((s) => s.content ?? [])].filter((c) => c?.data && /image/.test(c.mime_type ?? c.type ?? 'image'))
                return { assets: images.slice(0, 4).map((c) => b64asset('image', c.mime_type ?? 'image/png', c.data)) }
            },
        },
        {
            id: 'xai', name: 'xAI', shared: true, models: [{ id: 'grok-imagine-image-2.0', name: 'Grok Imagine Image 2.0' }],
            async run({ key, model, prompt, options }) {
                const r = await json('xAI', 'https://api.x.ai/v1/images/generations', {
                    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ model, prompt, n: options.count }),
                })
                return { assets: (r.data ?? []).map((d) => (d.b64_json ? b64asset('image', 'image/jpeg', d.b64_json) : urlAsset('image', d.url))).filter((a) => a.data || a.url) }
            },
        },
        {
            id: 'together', name: 'Together AI', shared: true, models: [{ id: 'black-forest-labs/FLUX.1-schnell', name: 'FLUX.1 schnell' }, { id: 'black-forest-labs/FLUX.1-dev', name: 'FLUX.1 dev' }],
            async run({ key, model, prompt, options }) {
                const [width, height] = ASPECT[options.aspect] ?? ASPECT['1:1']
                const r = await json('Together AI', 'https://api.together.ai/v1/images/generations', {
                    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ model, prompt, width, height, n: options.count, response_format: 'base64', output_format: 'png' }),
                })
                return { assets: (r.data ?? []).filter((d) => d.b64_json).map((d) => b64asset('image', 'image/png', d.b64_json)) }
            },
        },
        {
            id: 'stability', name: 'Stability AI', keyUrl: 'https://platform.stability.ai/account/keys', models: [{ id: 'core', name: 'Stable Image Core' }],
            async run({ key, prompt, options }) {
                const form = new FormData()
                form.set('prompt', prompt)
                form.set('aspect_ratio', options.aspect)
                form.set('output_format', 'png')
                const res = await call('Stability AI', 'https://api.stability.ai/v2beta/stable-image/generate/core', {
                    method: 'POST', headers: { Authorization: `Bearer ${key}`, Accept: 'image/*' }, body: form,
                })
                return { assets: [b64asset('image', res.headers.get('content-type') || 'image/png', await bytes(res))] }
            },
        },
        {
            id: 'bfl', name: 'Black Forest Labs', keyUrl: 'https://dashboard.bfl.ai', models: [{ id: 'flux-2-pro-preview', name: 'FLUX.2 Pro (preview)' }],
            async run({ key, model, prompt, options }) {
                const [width, height] = ASPECT[options.aspect] ?? ASPECT['1:1']
                const r = await json('Black Forest Labs', `https://api.bfl.ai/v1/${model}`, {
                    method: 'POST', headers: { 'x-key': key, accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, width, height }),
                })
                return { job: { id: needId(r.id), pollingUrl: r.polling_url } }
            },
            async poll({ key, job }) {
                if (!hostIn(job.pollingUrl, ['bfl.ai', 'bfl.ml'])) throw new MediaError('The job is not a Black Forest Labs job.', 400)
                const r = await json('Black Forest Labs', job.pollingUrl, { headers: { 'x-key': key, accept: 'application/json' } })
                if (r.status === 'Ready') return { status: 'done', assets: [urlAsset('image', r.result?.sample, { expires: '10 minutes' })] }
                if (['Error', 'Failed', 'Request Moderated', 'Content Moderated'].includes(r.status)) return { status: 'failed', error: `Black Forest Labs: ${r.status}` }
                return { status: 'running', detail: r.status || 'Generating' }
            },
        },
        fal('image', [{ id: 'fal-ai/flux/schnell', name: 'FLUX schnell' }]),
        replicate('image', [{ id: 'black-forest-labs/flux-schnell', name: 'FLUX schnell' }]),
    ],
    video: [
        {
            id: 'runway', name: 'Runway', keyUrl: 'https://dev.runwayml.com', image: 'optional', models: [{ id: 'seedance2_5', name: 'Seedance 2.5 (text to video)' }, { id: 'gen4.5', name: 'Gen-4.5 (image to video)', needsImage: true }],
            async run({ key, model, prompt, options, image }) {
                const ratio = options.aspect === '9:16' ? '720:1280' : '1280:720'
                const body = image ? { model: model === 'seedance2_5' ? 'gen4.5' : model, promptImage: image, promptText: prompt, ratio, duration: options.duration }
                    : { model, promptText: prompt, ratio, duration: options.duration }
                const r = await json('Runway', `https://api.dev.runwayml.com/v1/${image ? 'image_to_video' : 'text_to_video'}`, {
                    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'X-Runway-Version': '2024-11-06', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
                })
                return { job: { id: needId(r.id) } }
            },
            async poll({ key, job }) {
                const t = await json('Runway', `https://api.dev.runwayml.com/v1/tasks/${needId(job.id)}`, { headers: { Authorization: `Bearer ${key}`, 'X-Runway-Version': '2024-11-06' } })
                if (t.status === 'SUCCEEDED') return { status: 'done', assets: (t.output ?? []).map((u) => urlAsset('video', u, { expires: '24-48 hours' })) }
                if (t.status === 'FAILED' || t.status === 'CANCELLED') return { status: 'failed', error: `Runway: ${String(t.failure ?? t.status).slice(0, 200)}` }
                return { status: 'running', detail: t.status === 'THROTTLED' ? 'Waiting for capacity' : t.status === 'PENDING' ? 'Queued' : 'Generating' }
            },
        },
        fal('video', [{ id: 'fal-ai/veo3', name: 'Veo 3 (via fal)' }]),
        replicate('video', []),
    ],
    audio: [
        {
            id: 'openai', name: 'OpenAI', shared: true,
            models: [{ id: 'gpt-4o-mini-tts-2025-12-15', name: 'GPT-4o mini TTS (speech)', mode: 'speech' }, { id: 'tts-1-hd', name: 'TTS-1 HD (speech)', mode: 'speech' }],
            voices: ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'onyx', 'nova', 'sage', 'shimmer', 'verse', 'marin', 'cedar'],
            async run({ key, model, prompt, options }) {
                const res = await call('OpenAI', 'https://api.openai.com/v1/audio/speech', {
                    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ model, input: prompt.slice(0, 4096), voice: options.voice || 'alloy', response_format: 'mp3' }),
                })
                return { assets: [b64asset('audio', 'audio/mpeg', await bytes(res))] }
            },
        },
        {
            id: 'elevenlabs', name: 'ElevenLabs', keyUrl: 'https://elevenlabs.io/app/settings/api-keys',
            models: [
                { id: 'eleven_multilingual_v2', name: 'Multilingual v2 (speech)', mode: 'speech' },
                { id: 'eleven_text_to_sound_v2', name: 'Sound effects v2', mode: 'sfx' },
                { id: 'music_v1', name: 'Music v1', mode: 'music' },
            ],
            verify: (key) => call('ElevenLabs', 'https://api.elevenlabs.io/v2/voices?page_size=1', { headers: { 'xi-api-key': key } }),
            async voices(key) {
                const r = await json('ElevenLabs', 'https://api.elevenlabs.io/v2/voices?page_size=50', { headers: { 'xi-api-key': key } })
                return (r.voices ?? []).map((v) => ({ id: v.voice_id, name: v.name }))
            },
            async run({ key, model, prompt, options }) {
                const mode = this.models.find((m) => m.id === model)?.mode ?? 'speech'
                const q = '?output_format=mp3_44100_128'
                const headers = { 'xi-api-key': key, 'Content-Type': 'application/json' }
                const [url, body] = mode === 'sfx'
                    ? ['https://api.elevenlabs.io/v1/sound-generation', { text: prompt, model_id: model, ...(options.seconds ? { duration_seconds: Math.min(30, options.seconds) } : {}) }]
                    : mode === 'music'
                        ? ['https://api.elevenlabs.io/v1/music', { prompt, model_id: model, music_length_ms: Math.max(3000, Math.min(600000, (options.seconds || 30) * 1000)) }]
                        : [`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(options.voice || 'JBFqnCBsd6RMkjVDRZzb')}`, { text: prompt, model_id: model }]
                const res = await call('ElevenLabs', url + q, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(240_000) })
                return { assets: [b64asset('audio', 'audio/mpeg', await bytes(res))] }
            },
        },
        {
            id: 'gemini', name: 'Google Gemini', shared: true, models: [{ id: 'gemini-3.8-flash-tts', name: 'Gemini 3.8 Flash TTS (speech)', mode: 'speech' }],
            voices: ['Kore', 'Puck', 'Zephyr', 'Charon', 'Fenrir', 'Aoede', 'Leda', 'Orus'],
            async run({ key, model, prompt, options }) {
                const r = await json('Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/interactions', {
                    method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
                    body: JSON.stringify({ model, input: [{ type: 'user_input', content: [{ type: 'text', text: prompt }] }], response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice: options.voice || 'Kore' }] } }),
                })
                const audio = (r.steps ?? []).flatMap((s) => s.content ?? []).find((c) => c?.data)
                return { assets: audio ? [b64asset('audio', audio.mime_type || 'audio/wav', audio.data)] : [] }
            },
        },
        fal('audio', [{ id: 'fal-ai/stable-audio', name: 'Stable Audio (music & sound)' }]),
        replicate('audio', [{ id: 'meta/musicgen', name: 'MusicGen' }]),
    ],
    '3d': [
        {
            id: 'meshy', name: 'Meshy', keyUrl: 'https://www.meshy.ai/settings/api', image: 'optional', models: [{ id: 'latest', name: 'Meshy (text or image)' }],
            async run({ key, prompt, image }) {
                const [path, body] = image ? ['v1/image-to-3d', { image_url: image }] : ['v2/text-to-3d', { mode: 'preview', prompt }]
                const r = await json('Meshy', `https://api.meshy.ai/openapi/${path}`, {
                    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
                })
                return { job: { id: needId(r.result), path } }
            },
            async poll({ key, job }) {
                if (!['v1/image-to-3d', 'v2/text-to-3d'].includes(job.path)) throw new MediaError('The job is not a Meshy job.', 400)
                const t = await json('Meshy', `https://api.meshy.ai/openapi/${job.path}/${needId(job.id)}`, { headers: { Authorization: `Bearer ${key}` } })
                if (t.status === 'SUCCEEDED') return { status: 'done', assets: [urlAsset('3d', t.model_urls?.glb, { mime: 'model/gltf-binary', thumbnail: t.thumbnail_url })] }
                if (t.status === 'FAILED' || t.status === 'CANCELED') return { status: 'failed', error: `Meshy: ${String(t.task_error?.message ?? t.status).slice(0, 200)}` }
                return { status: 'running', detail: t.progress != null ? `Generating ${t.progress}%` : 'Generating', progress: t.progress }
            },
        },
        {
            id: 'tripo', name: 'Tripo', keyUrl: 'https://platform.tripo3d.ai', models: [{ id: 'v3.1-20260211', name: 'Tripo v3.1 (text)' }],
            async run({ key, model, prompt }) {
                const r = await json('Tripo', 'https://openapi.tripo3d.ai/v3/generation/text-to-model', {
                    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, model }),
                })
                return { job: { id: needId(r.data?.task_id) } }
            },
            async poll({ key, job }) {
                const t = await json('Tripo', `https://openapi.tripo3d.ai/v3/tasks/${needId(job.id)}`, { headers: { Authorization: `Bearer ${key}` } })
                const d = t.data ?? {}
                if (d.status === 'success') return { status: 'done', assets: [urlAsset('3d', d.output?.model_url, { mime: 'model/gltf-binary', proxy: 'tripo', expires: '5 minutes' })] }
                if (['failed', 'cancelled'].includes(d.status)) return { status: 'failed', error: `Tripo: ${d.status}` }
                return { status: 'running', detail: d.progress != null ? `Generating ${d.progress}%` : 'Generating', progress: d.progress }
            },
        },
        {
            id: 'stability', name: 'Stability AI', keyUrl: 'https://platform.stability.ai/account/keys', image: 'required', models: [{ id: 'stable-fast-3d', name: 'Stable Fast 3D (image)' }, { id: 'stable-point-aware-3d', name: 'Stable Point Aware 3D (image)' }],
            async run({ key, model, image }) {
                const img = dataUriParts(image)
                if (!img) throw new MediaError('Stability 3D needs an input image.', 400)
                const form = new FormData()
                form.set('image', new Blob([img.buffer], { type: img.mime }), 'input')
                const res = await call('Stability AI', `https://api.stability.ai/v2beta/3d/${model}`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form })
                return { assets: [b64asset('3d', 'model/gltf-binary', await bytes(res))] }
            },
        },
        fal('3d', [{ id: 'fal-ai/trellis', name: 'TRELLIS (image to 3D)' }]),
    ],
}
MEDIA['3d'].find((p) => p.id === 'fal').image = 'required'

export const KINDS = Object.keys(MEDIA)
export const findMedia = (kind, id) => MEDIA[kind]?.find((p) => p.id === id)

// What the browser may know: providers, models and options, never keys.
export const mediaCatalog = () =>
    Object.fromEntries(KINDS.map((k) => [k, MEDIA[k].map((p) => ({
        id: p.id, name: p.name, shared: Boolean(p.shared), keyUrl: p.keyUrl, any: Boolean(p.any), image: p.image ?? (p.any ? 'optional' : null),
        async: Boolean(p.poll), models: p.models, voices: Array.isArray(p.voices) ? p.voices : undefined, liveVoices: typeof p.voices === 'function',
        verifiable: Boolean(p.verify),
    }))]))

// Validates a generate request. Returns { error } or the parsed request.
export function parseGenerate(body) {
    const p = findMedia(body?.kind, body?.provider)
    if (!p) return { error: 'unknown media provider' }
    const model = typeof body.model === 'string' ? body.model.trim() : ''
    if (!model || model.length > 200 || (!p.any && !p.models.some((m) => m.id === model))) return { error: 'choose a model' }
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
    if (body.kind !== '3d' && !prompt) return { error: 'write a prompt' }
    if (prompt.length > 4000) return { error: 'the prompt is over 4,000 characters' }
    const image = typeof body.image === 'string' && body.image ? body.image : undefined
    if (image && !dataUriParts(image)?.mime.startsWith('image/')) return { error: 'the input image is not a valid image' }
    if (p.image === 'required' && !image) return { error: `${p.name} needs an input image` }
    if (body.kind === '3d' && !prompt && !image) return { error: 'write a prompt or add an image' }
    const o = body.options ?? {}
    const options = {
        aspect: ['1:1', '16:9', '9:16'].includes(o.aspect) ? o.aspect : '1:1',
        count: Math.min(4, Math.max(1, Number(o.count) || 1)),
        duration: Math.min(10, Math.max(2, Number(o.duration) || 5)),
        seconds: Number(o.seconds) > 0 ? Math.min(600, Number(o.seconds)) : undefined,
        voice: typeof o.voice === 'string' && /^[\w-]{1,64}$/.test(o.voice) ? o.voice : undefined,
    }
    const apiKey = typeof body.apiKey === 'string' && body.apiKey.length <= 500 ? body.apiKey.trim() : ''
    if (!apiKey) return { error: `Add your ${p.name} key in Settings.` }
    return { p, kind: body.kind, model, prompt, image, options, apiKey }
}

// Checks a URL for the download proxy: only provider file hosts, public addresses, https.
export async function checkDownload(provider, url) {
    const hosts = DOWNLOAD_HOSTS[provider]
    if (!hosts || !hostIn(url, hosts)) throw new MediaError('That file is not from a supported provider.', 400)
    await checkUrl(url)
}
