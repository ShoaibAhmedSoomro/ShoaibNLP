// Offline self-check: `node providers.check.js` (fetch is stubbed; no network, no real keys).
import assert from 'node:assert/strict'
import { credentials, filterModels, findProvider, listModels, listModelsCached } from './providers.js'
import { parseChatRequest } from './index.js'

const realFetch = globalThis.fetch

// Model filter keeps chat models only; Together's bare-array list with types.
const openai = findProvider('openai')
assert.deepEqual(filterModels(openai, [{ id: 'gpt-4o-mini' }, { id: 'text-embedding-3-small' }, { id: 'whisper-1' }, { id: 'o3' }, { id: 'gpt-4o-realtime-preview' }, { id: 'dall-e-3' }]).map((m) => m.id), ['gpt-4o-mini', 'o3'])
assert.deepEqual(filterModels(findProvider('gemini'), [{ id: 'models/gemini-2.5-flash' }, { id: 'models/text-embedding-004' }]).map((m) => m.id), ['gemini-2.5-flash'])

// Request validation at the trust boundary.
const msg = [{ role: 'user', content: 'hi' }]
assert.ok(parseChatRequest({}).error)
assert.ok(parseChatRequest({ provider: 'evil', model: 'x', messages: msg }).error, 'unknown provider rejected')
assert.ok(parseChatRequest({ provider: 'groq', model: 'http://evil/../x y', messages: msg }).error, 'bad model id rejected')
assert.ok(parseChatRequest({ provider: 'groq', model: 'm', messages: [{ role: 'system', content: 'x' }] }).error, 'system role rejected')
assert.equal(parseChatRequest({ message: 'hi' }).provider.id, 'openai', 'legacy shape still works')
// Attached images: user messages only, raster data URLs only, size-capped; text can be empty when an image is attached.
const img = 'data:image/jpeg;base64,/9j/4AAQ'
assert.deepEqual(parseChatRequest({ provider: 'groq', model: 'm', messages: [{ role: 'user', content: '', images: [img] }] }).messages, [{ role: 'user', content: '', images: [img] }])
assert.ok(parseChatRequest({ provider: 'groq', model: 'm', messages: [{ role: 'user', content: 'x', images: ['data:image/svg+xml;base64,PHN2Zz4='] }] }).error, 'svg rejected')
assert.ok(parseChatRequest({ provider: 'groq', model: 'm', messages: [{ role: 'user', content: 'x', images: ['https://evil/x.png'] }] }).error, 'remote url rejected')
assert.ok(parseChatRequest({ provider: 'groq', model: 'm', messages: [{ role: 'assistant', content: 'x', images: [img] }, { role: 'user', content: 'y' }] }).error, 'assistant images rejected')
assert.ok(parseChatRequest({ provider: 'groq', model: 'm', messages: [{ role: 'user', content: 'x', images: [img + 'A'.repeat(3_000_000)] }] }).error, 'oversized rejected')
assert.ok(parseChatRequest({ provider: 'groq', model: 'm', messages: [{ role: 'user', content: '' }] }).error, 'empty text without image rejected')
assert.equal(parseChatRequest({ provider: 'groq', model: 'm', messages: msg }).messages[0].images, undefined, 'no images field added')
assert.ok(parseChatRequest({ provider: 'groq', model: 'm', messages: msg, skills: [{ name: '../etc', body: 'x' }] }).error, 'bad skill name rejected')
assert.ok(parseChatRequest({ provider: 'groq', model: 'm', messages: msg, skills: [{ name: 'a', body: 'x'.repeat(60001) }] }).error, 'oversized skill rejected')
assert.equal(parseChatRequest({ provider: 'groq', model: 'm', messages: msg, skills: [{ name: 'my-plugin:review', description: 'd', body: 'b' }] }).skills[0].name, 'my-plugin:review')

// Credentials: the visitor's key wins; server env keys only count locally.
const groq = findProvider('groq')
assert.equal((await credentials(groq, { apiKey: 'visitor' }, { GROQ_API_KEY: 'server' }, true)).key, 'visitor')
assert.equal((await credentials(groq, {}, { GROQ_API_KEY: 'server' }, true)).key, 'server')
assert.equal((await credentials(groq, {}, { GROQ_API_KEY: 'server' }, false)).key, undefined, 'deployed: server keys are never used')
assert.equal((await credentials(openai, { apiKey: 'k' }, { OPENAI_ORG: 'org-1' }, false)).org, undefined, 'deployed: no server org header')
// Custom endpoints: localhost is fine on your own computer, refused when deployed.
const custom = findProvider('custom')
assert.equal((await credentials(custom, { baseUrl: 'http://127.0.0.1:1234/v1/' }, {}, true)).baseUrl, 'http://127.0.0.1:1234/v1')
await assert.rejects(credentials(custom, { baseUrl: 'http://127.0.0.1:1234/v1' }, {}, false), /refused/)
await assert.rejects(credentials(custom, { baseUrl: 'file:///etc/passwd' }, {}, true), /http or https/)
await assert.rejects(credentials(findProvider('ollama'), {}, { OLLAMA_URL: 'http://localhost:11434/v1' }, false), /own computer/)

// Model lists: keys never leak, Together's array shape, Perplexity's key check, redirects refused when deployed.
const SECRET = 'sk-test-SECRET-123'
const seen = []
globalThis.fetch = async (url, init = {}) => {
    const auth = init.headers?.Authorization
    seen.push([String(url), auth])
    if (String(url).includes('groq')) return new Response(`{"error":{"message":"Incorrect API key ${SECRET}"}}`, { status: 401 })
    if (String(url).includes('together')) return Response.json([{ id: 'meta-llama/Llama-3-70b', type: 'chat' }, { id: 'BAAI/bge', type: 'embedding' }])
    if (String(url).includes('perplexity')) return auth === 'Bearer good' ? Response.json({ data: [] }) : new Response('{}', { status: 401 })
    if (String(url).includes('8.8.8.8')) return new Response('', { status: 302, headers: { Location: 'http://127.0.0.1/' } })
    if (String(url).includes('mistral')) return Response.json({ data: [{ id: auth === 'Bearer key-a' ? 'model-for-a' : 'model-for-b' }] })
    return new Response('{}', { status: 500 })
}
await assert.rejects(listModels(groq, { key: SECRET, baseUrl: groq.baseUrl }), (e) => e.message === 'Groq rejected the API key.' && !e.message.includes(SECRET))
assert.deepEqual((await listModels(findProvider('together'), { key: 'k', baseUrl: findProvider('together').baseUrl })).map((m) => m.id), ['meta-llama/Llama-3-70b'])
const pplx = findProvider('perplexity')
assert.ok((await listModels(pplx, { key: 'good' })).some((m) => m.id === 'sonar'))
await assert.rejects(listModels(pplx, { key: 'bad' }), /rejected the API key/)
await assert.rejects(listModels(custom, { baseUrl: 'http://8.8.8.8/v1', noRedirects: true }), /redirect/)
// Two visitors' keys never share a cached list.
const mistral = findProvider('mistral')
assert.equal((await listModelsCached(mistral, { key: 'key-a', baseUrl: mistral.baseUrl }))[0].id, 'model-for-a')
assert.equal((await listModelsCached(mistral, { key: 'key-b', baseUrl: mistral.baseUrl }))[0].id, 'model-for-b')

// Deployed mode over HTTP: a server key in env is never used and never revealed.
process.env.VERCEL = '1'
process.env.GROQ_API_KEY = SECRET
const { default: deployedApp } = await import('./index.js?deployed')
const server = deployedApp.listen(0)
const base = `http://127.0.0.1:${server.address().port}`
globalThis.fetch = realFetch
try {
    const catalog = await (await fetch(`${base}/api/providers`)).json()
    assert.equal(catalog.mode, 'deployed')
    assert.ok(!JSON.stringify(catalog).includes(SECRET))
    assert.ok(catalog.providers.every((p) => !p.serverReady), 'deployed: nothing is server-ready')
    assert.ok(!catalog.providers.some((p) => p.id === 'ollama'), 'deployed: no local-only providers')
    const keyless = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'groq', model: 'm', messages: msg }) })
    assert.equal(keyless.status, 400, 'deployed: keyless chat refused, server key unused')
    const cross = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: '{}' })
    assert.equal(cross.status, 403, 'cross-site POST refused')
    const form = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' })
    assert.equal(form.status, 415, 'non-JSON refused')
} finally {
    server.close()
}

console.log('providers check passed')
