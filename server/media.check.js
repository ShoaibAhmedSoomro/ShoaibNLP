// Offline self-check for media generation: `node media.check.js` (fetch is stubbed; no network, no real keys).
import assert from 'node:assert/strict'
import { checkDownload, findMedia, findMediaUrls, mediaCatalog, parseGenerate } from './media.js'

// Output parsing across aggregator shapes.
assert.deepEqual(findMediaUrls({ images: [{ url: 'https://v3.fal.media/a.png' }] }), ['https://v3.fal.media/a.png'])
assert.deepEqual(findMediaUrls({ video: { url: 'https://x/v.mp4' } }), ['https://x/v.mp4'])
assert.deepEqual(findMediaUrls(['https://replicate.delivery/1.png', 'https://replicate.delivery/2.png']), ['https://replicate.delivery/1.png', 'https://replicate.delivery/2.png'])
assert.deepEqual(findMediaUrls('https://replicate.delivery/o.wav'), ['https://replicate.delivery/o.wav'])
assert.deepEqual(findMediaUrls({ model_mesh: { url: 'https://f/m.glb', content_type: 'model/gltf-binary' } }), ['https://f/m.glb'])

// Catalog never carries keys; every kind has providers.
const catalog = mediaCatalog()
assert.deepEqual(Object.keys(catalog), ['image', 'video', 'audio', '3d'])
assert.ok(Object.values(catalog).every((list) => list.length >= 3))

// Request validation.
const base = { kind: 'image', provider: 'openai', model: 'gpt-image-2', prompt: 'a cat', apiKey: 'k' }
assert.ok(parseGenerate({ ...base, provider: 'nope' }).error)
assert.ok(parseGenerate({ ...base, model: 'not-listed' }).error, 'fixed-model providers only take listed models')
assert.ok(!parseGenerate({ ...base, provider: 'fal', model: 'fal-ai/anything/new' }).error, 'aggregators take any model id')
assert.ok(parseGenerate({ ...base, prompt: ' ' }).error)
assert.ok(parseGenerate({ ...base, apiKey: '' }).error)
assert.ok(parseGenerate({ ...base, image: 'data:text/html;base64,PGI+' }).error, 'non-image input refused')
assert.ok(parseGenerate({ kind: '3d', provider: 'stability', model: 'stable-fast-3d', apiKey: 'k' }).error, 'image required')
assert.equal(parseGenerate({ ...base, options: { count: 99, aspect: 'weird' } }).options.count, 4)
assert.equal(parseGenerate({ ...base, options: { aspect: 'weird' } }).options.aspect, '1:1')

// Job tokens come from the browser: URLs outside the provider's hosts are refused (no SSRF).
await assert.rejects(findMedia('image', 'fal').poll({ key: 'k', job: { id: 'x', statusUrl: 'http://169.254.169.254/', responseUrl: 'https://queue.fal.run/r' } }), /not a fal job/)
await assert.rejects(findMedia('image', 'bfl').poll({ key: 'k', job: { id: 'x', pollingUrl: 'https://evil.example/poll' } }), /not a Black Forest Labs job/)
await assert.rejects(findMedia('3d', 'meshy').poll({ key: 'k', job: { id: 'x', path: '../../admin' } }), /not a Meshy job/)
await assert.rejects(findMedia('video', 'runway').poll({ key: 'k', job: { id: '../x y' } }), /not valid/)
await assert.rejects(checkDownload('replicate', 'https://evil.example/file'), /not from a supported provider/)
await assert.rejects(checkDownload('nope', 'https://replicate.delivery/x'), /not from a supported provider/)

// Flows with a stubbed fetch.
const seen = []
globalThis.fetch = async (url, init = {}) => {
    seen.push([String(url), init.headers])
    if (String(url).includes('api.openai.com/v1/images')) return Response.json({ data: [{ b64_json: 'aW1n' }] })
    if (String(url) === 'https://queue.fal.run/fal-ai/flux/schnell') return Response.json({ request_id: 'req-1', status_url: 'https://queue.fal.run/fal-ai/flux/requests/req-1/status', response_url: 'https://queue.fal.run/fal-ai/flux/requests/req-1' })
    if (String(url).endsWith('/status')) return Response.json({ status: 'COMPLETED' })
    if (String(url).endsWith('/requests/req-1')) return Response.json({ images: [{ url: 'https://v3.fal.media/out.png' }] })
    if (String(url).includes('api.meshy.ai/openapi/v2/text-to-3d/')) return Response.json({ status: 'IN_PROGRESS', progress: 40 })
    if (String(url).includes('api.meshy.ai')) return Response.json({ result: 'task-9' })
    if (String(url).includes('sound-generation')) return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'audio/mpeg' } })
    if (String(url).includes('generate/core')) return new Response('', { status: 401 })
    return new Response('{}', { status: 500 })
}
const img = await findMedia('image', 'openai').run({ key: 'k', model: 'gpt-image-2', prompt: 'cat', options: { aspect: '16:9', count: 1 } })
assert.deepEqual(img.assets, [{ type: 'image', mime: 'image/png', data: 'aW1n' }])
const falJob = await findMedia('image', 'fal').run({ key: 'fk', model: 'fal-ai/flux/schnell', prompt: 'cat', options: { count: 1 } })
assert.equal(falJob.job.id, 'req-1')
assert.equal(seen.at(-1)[1].Authorization, 'Key fk', 'fal uses "Key" auth')
const falDone = await findMedia('image', 'fal').poll({ key: 'fk', job: falJob.job })
assert.deepEqual(falDone, { status: 'done', assets: [{ type: 'image', url: 'https://v3.fal.media/out.png' }] })
const meshy = await findMedia('3d', 'meshy').run({ key: 'mk', prompt: 'a chair', options: {} })
assert.deepEqual(await findMedia('3d', 'meshy').poll({ key: 'mk', job: meshy.job }), { status: 'running', detail: 'Generating 40%', progress: 40 })
const sfx = await findMedia('audio', 'elevenlabs').run({ key: 'ek', model: 'eleven_text_to_sound_v2', prompt: 'rain', options: { seconds: 5 } })
assert.deepEqual(sfx.assets, [{ type: 'audio', mime: 'audio/mpeg', data: 'AQID' }])
await assert.rejects(findMedia('image', 'stability').run({ key: 'bad', prompt: 'x', options: { aspect: '1:1' } }), /Stability AI rejected the API key/)

console.log('media check passed')
