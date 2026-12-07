// AI providers: one table, one OpenAI-compatible adapter, plus the official SDK for Anthropic.
// Keys come from the visitor's request ("bring your own key"). Only in local mode may the server's own
// env keys fill in for a provider the visitor hasn't set up. Keys and upstream bodies never reach the browser.
import Anthropic from '@anthropic-ai/sdk'
import { checkUrl } from './tools.js'

const NOT_CHAT = /(embed|embedding|tts|whisper|transcri|audio|realtime|image|dall-e|moderation|ocr|guard|aqa|imagen|veo|search-preview|computer-use|rerank|flux|stable-diffusion)/i

// keyUrl: where a visitor gets a key (shown in Settings).
export const PROVIDERS = [
    { id: 'openai', name: 'OpenAI', keyEnv: ['OPENAI_API_KEY', 'API_KEY'], baseUrl: 'https://api.openai.com/v1',
        include: /^(gpt|o\d|chatgpt)/i, tokenParam: 'max_completion_tokens', keyUrl: 'https://platform.openai.com/api-keys' },
    { id: 'anthropic', name: 'Anthropic', keyEnv: ['ANTHROPIC_API_KEY'], native: 'anthropic', keyUrl: 'https://platform.claude.com/settings/keys' },
    { id: 'gemini', name: 'Google Gemini', keyEnv: ['GEMINI_API_KEY'], baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        include: /gemini|gemma/i, keyUrl: 'https://aistudio.google.com/apikey' },
    { id: 'xai', name: 'xAI', keyEnv: ['XAI_API_KEY'], baseUrl: 'https://api.x.ai/v1', include: /grok/i, keyUrl: 'https://console.x.ai' },
    { id: 'groq', name: 'Groq', keyEnv: ['GROQ_API_KEY'], baseUrl: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys' },
    { id: 'mistral', name: 'Mistral', keyEnv: ['MISTRAL_API_KEY'], baseUrl: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys' },
    { id: 'deepseek', name: 'DeepSeek', keyEnv: ['DEEPSEEK_API_KEY'], baseUrl: 'https://api.deepseek.com', keyUrl: 'https://platform.deepseek.com/api_keys' },
    { id: 'together', name: 'Together AI', keyEnv: ['TOGETHER_API_KEY'], baseUrl: 'https://api.together.xyz/v1',
        chatOnly: true, keyUrl: 'https://api.together.ai/settings/api-keys' },
    { id: 'fireworks', name: 'Fireworks', keyEnv: ['FIREWORKS_API_KEY'], baseUrl: 'https://api.fireworks.ai/inference/v1', keyUrl: 'https://app.fireworks.ai/settings/users/api-keys' },
    { id: 'cerebras', name: 'Cerebras', keyEnv: ['CEREBRAS_API_KEY'], baseUrl: 'https://api.cerebras.ai/v1', keyUrl: 'https://cloud.cerebras.ai' },
    // Perplexity's /v1/models lists its Agent API models, not chat models: use it only to check the key.
    { id: 'perplexity', name: 'Perplexity', keyEnv: ['PERPLEXITY_API_KEY'], baseUrl: 'https://api.perplexity.ai', keyCheckUrl: 'https://api.perplexity.ai/v1/models',
        staticModels: ['sonar', 'sonar-pro', 'sonar-reasoning-pro', 'sonar-deep-research'], keyUrl: 'https://console.perplexity.ai/' },
    // OpenRouter lists models without a key; chatting needs one.
    { id: 'openrouter', name: 'OpenRouter', keyEnv: ['OPENROUTER_API_KEY'], baseUrl: 'https://openrouter.ai/api/v1', publicModels: true, keyUrl: 'https://openrouter.ai/keys' },
    // Local only: OLLAMA_URL in server/.env (e.g. http://localhost:11434/v1). No key.
    { id: 'ollama', name: 'Ollama', urlEnv: 'OLLAMA_URL', localOnly: true },
    // Any OpenAI-compatible server (LM Studio, vLLM, a gateway...). Base URL and optional key come from the visitor.
    { id: 'custom', name: 'Custom endpoint', custom: true },
]

export const findProvider = (id) => PROVIDERS.find((p) => p.id === id)

// Resolves { key, baseUrl } for one request. `local` = running on your own machine (not deployed).
// Throws ProviderError-style messages as plain Errors with status 400 for bad custom URLs.
export async function credentials(p, { apiKey, baseUrl } = {}, env, local) {
    if (p.custom) {
        if (typeof baseUrl !== 'string' || !baseUrl) throw Object.assign(new Error('A custom endpoint needs a base URL.'), { status: 400 })
        let url
        try {
            url = new URL(baseUrl)
        } catch {
            throw Object.assign(new Error('The custom base URL is not valid.'), { status: 400 })
        }
        if (!/^https?:$/.test(url.protocol)) throw Object.assign(new Error('The custom base URL must be http or https.'), { status: 400 })
        // Deployed: visitor input must not reach the host's private network. Local: LM Studio on localhost is fine.
        if (!local) await checkUrl(url.href).catch((e) => {
            throw Object.assign(new Error(`Custom endpoint refused: ${e.message}.`), { status: 400 })
        })
        return { key: apiKey || undefined, baseUrl: url.href.replace(/\/+$/, ''), noRedirects: !local }
    }
    if (p.localOnly) {
        if (!local) throw Object.assign(new Error(`${p.name} only works when you run ShoaibNLP on your own computer.`), { status: 400 })
        return { key: undefined, baseUrl: env[p.urlEnv]?.replace(/\/+$/, '') }
    }
    const envKey = local ? p.keyEnv?.map((k) => env[k]).find(Boolean) : undefined
    return { key: apiKey || envKey, baseUrl: p.baseUrl, fromEnv: !apiKey && Boolean(envKey), org: local && p.id === 'openai' ? env.OPENAI_ORG : undefined }
}

// Usable without the visitor's key? (local env key, local Ollama URL)
export const serverReady = (p, env, local) =>
    local && (p.localOnly ? Boolean(env[p.urlEnv]) : Boolean(p.keyEnv?.some((k) => env[k])))

// Pure: keep chat models, drop embeddings/audio/image etc., sort by name.
export const filterModels = (p, models) =>
    models
        .filter((m) => !p.chatOnly || !m.type || m.type === 'chat')
        .map((m) => ({ id: String(m.id).replace(/^models\//, ''), name: m.display_name || m.name || m.id }))
        .map((m) => ({ ...m, name: String(m.name).replace(/^models\//, '') }))
        .filter((m) => !NOT_CHAT.test(m.id) && (!p.include || p.include.test(m.id)))
        .sort((a, b) => a.name.localeCompare(b.name))

// Turns an upstream status into our own message: never echo provider bodies (they can quote keys).
export class ProviderError extends Error {
    constructor(provider, status) {
        const why = {
            400: 'rejected the request (the model may not support chat)',
            401: 'rejected the API key', 403: 'refused access to this model',
            404: 'could not find that model', 429: 'is rate limiting you or you are out of credit',
            idle: 'stopped responding', dropped: 'dropped the connection part-way through the reply',
            redirect: 'tried to redirect the request, which is not allowed',
        }[status] || (status ? `failed (${status})` : 'could not be reached')
        super(`${provider.name} ${why}.`)
        this.status = status
    }
}

export const anthropicClient = (key) => new Anthropic({ apiKey: key, maxRetries: 1, timeout: 60_000 })

// Fetch to a provider. Custom endpoints in deployed mode may not redirect (a redirect could point inward).
export async function providerFetch(p, cred, path, init = {}) {
    const res = await fetch(`${cred.baseUrl}${path}`, { ...init, redirect: cred.noRedirects ? 'manual' : 'follow' }).catch((e) => {
        if (init.signal?.aborted) throw e
        throw new ProviderError(p)
    })
    if (res.status >= 300 && res.status < 400) throw new ProviderError(p, 'redirect')
    return res
}

// Lists a provider's chat models with the given credentials. A successful call also proves the key works.
export async function listModels(p, cred) {
    if (!p.publicModels && !p.localOnly && !p.custom && !cred.key) throw Object.assign(new Error(`${p.name} needs an API key.`), { status: 400 })
    if (p.native === 'anthropic') {
        const models = []
        try {
            for await (const m of anthropicClient(cred.key).models.list()) models.push(m)
        } catch (e) {
            throw new ProviderError(p, e.status)
        }
        return filterModels(p, models)
    }
    if (p.staticModels) {
        const res = await fetch(p.keyCheckUrl, { headers: { Authorization: `Bearer ${cred.key}` }, signal: AbortSignal.timeout(8000) }).catch(() => null)
        if (!res?.ok) throw new ProviderError(p, res?.status)
        return p.staticModels.map((id) => ({ id, name: id }))
    }
    const res = await providerFetch(p, cred, '/models', {
        headers: cred.key ? { Authorization: `Bearer ${cred.key}` } : {},
        signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) throw new ProviderError(p, res.status)
    const body = await res.json()
    return filterModels(p, Array.isArray(body) ? body : body.data ?? body.models ?? [])
}

// Only keyless lists are cached (OpenRouter's public list, local env-key lists): never share one visitor's list with another.
const cache = new Map()
const TTL = 10 * 60 * 1000
export async function listModelsCached(p, cred, { refresh = false, cacheable = false } = {}) {
    if (!cacheable) return listModels(p, cred)
    const hit = cache.get(p.id)
    if (!refresh && hit && Date.now() - hit.at < TTL) return hit.models
    const models = await listModels(p, cred)
    cache.set(p.id, { at: Date.now(), models })
    return models
}
