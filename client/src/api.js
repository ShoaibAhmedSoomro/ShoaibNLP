// Same origin when deployed (/api on Vercel); the local server during development.
import { toApiMessages } from './attachments'

const API_URL = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:3080/api' : '/api')

const readJson = async (response) => {
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`)
    return data
}

const post = (path, body, signal) =>
    fetch(`${API_URL}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })

const request = async (run) => {
    let response
    try {
        response = await run()
    } catch {
        throw new Error("Can't reach the server. Is it running?")
    }
    return readJson(response)
}

// { mode: 'local'|'deployed', providers: [{ id, name, keyUrl, custom, localOnly, publicModels, serverReady }], tools: { browser, serverSearch } }
export const fetchCatalog = () => request(() => fetch(`${API_URL}/providers`))

// Lists a provider's chat models; with a key this also proves the key works. -> [{ id, name }]
export const fetchModels = ({ provider, apiKey, baseUrl, refresh }) =>
    request(() => post('/models', { provider, apiKey, baseUrl, refresh })).then((d) => d.models)

// Streams a reply: calls onEvent for each server event (text, tool_start, tool_end, notice).
// Resolves on `done`; throws with the server's message on `error`, a failed request, or a dropped connection.
// Error bubbles and empty replies are never sent as history. Keys travel in the body, never in a URL.
export async function streamResponse({ provider, apiKey, baseUrl, model, messages, tools, toolKeys, skills, signal, onEvent }) {
    // Images get whatever room the rest of the request leaves under the server's 4 MB body limit.
    const imageBudget = Math.min(3_000_000, 3_800_000 - JSON.stringify({ skills, m: toApiMessages(messages, 0) }).length)
    let response
    try {
        response = await post('/chat', {
            provider,
            apiKey,
            baseUrl,
            model,
            tools,
            toolKeys,
            skills,
            messages: toApiMessages(messages, imageBudget),
        }, signal)
    } catch (e) {
        if (signal?.aborted) throw e
        throw new Error("Can't reach the server. Is it running?")
    }
    if (!response.ok) await readJson(response) // throws the server's validation message

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let nl
        while ((nl = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, nl).trim()
            buffer = buffer.slice(nl + 1)
            if (!line) continue
            const event = JSON.parse(line)
            if (event.type === 'done') return event
            if (event.type === 'error') throw new Error(event.message)
            onEvent(event)
        }
    }
    throw new Error('The connection to the server was lost before the reply finished.')
}

// ---------- Media generation ----------
// { image: [...], video: [...], audio: [...], '3d': [...] } providers with models and options (no keys).
export const fetchMediaCatalog = () => request(() => fetch(`${API_URL}/media`))
// -> { assets } right away, or { job } to poll with mediaStatus.
export const generateMedia = (body) => request(() => post('/media/generate', body))
// -> { status: 'running'|'done'|'failed', detail?, progress?, assets?, error? }
export const mediaStatus = (job, apiKey) => request(() => post('/media/status', { job, apiKey }))
export const verifyMediaKey = (provider, apiKey) => request(() => post('/media/verify', { provider, apiKey }))
export const mediaVoices = (provider, apiKey) => request(() => post('/media/voices', { provider, apiKey })).then((d) => d.voices)
// Files the browser can't fetch itself (Replicate needs the key; Tripo links expire in minutes).
export async function downloadMedia(provider, url, apiKey) {
    let res
    try {
        res = await post('/media/download', { provider, url, apiKey })
    } catch {
        throw new Error("Can't reach the server. Is it running?")
    }
    if (!res.ok) await readJson(res)
    return res.blob()
}
