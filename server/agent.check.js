// Offline self-check for the agent and tools: `node agent.check.js` (fetch is stubbed; no network).
import assert from 'node:assert/strict'
import { calculate, checkUrl, isPrivateAddress, htmlToText } from './tools.js'
import { runAgent, systemPrompt, invokedSkills } from './agent.js'
import { findProvider } from './providers.js'

// Calculator: precedence, right-associative power, functions, and refusal of anything else.
assert.equal(calculate('2 + 3 * 4'), 14)
assert.equal(calculate('2^3^2'), 512)
assert.equal(calculate('-(3 - 5) * 2'), 4)
assert.equal(calculate('sqrt(16) + max(1, 7, 3)'), 11)
assert.equal(calculate('10 % 4'), 2)
assert.ok(Math.abs(calculate('sin(pi/2)') - 1) < 1e-12)
for (const bad of ['process.exit()', '2 +', '1/0', 'constructor', '(1', '"a"']) assert.throws(() => calculate(bad), undefined, bad)

// Private address table.
for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', '::ffff:127.0.0.1', '::ffff:7f00:1', 'fe80::1', 'fd00::1', '0:0:0:0:0:ffff:7f00:1'])
    assert.equal(isPrivateAddress(ip), true, ip)
for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip)
// URL forms that normalise to loopback are refused; non-web schemes too.
for (const u of ['http://2130706433/', 'http://0x7f.0.0.1/', 'http://127.1/', 'http://[::1]:3080/', 'http://localhost:3080/', 'file:///etc/passwd', 'http://user:pw@example.com/'])
    await assert.rejects(checkUrl(u), undefined, u)
assert.equal(htmlToText('<p>Hi&amp;<b>yo</b></p><script>x()</script>'), 'Hi& yo')

// Agent loop against a stubbed OpenAI-compatible stream: a tool call split across chunks and mid-line, then an answer.
const provider = findProvider('ollama')
const cred = { baseUrl: 'http://stub/v1' }
const sse = (parts) => new Response(new ReadableStream({
    start(c) {
        for (const p of parts) c.enqueue(new TextEncoder().encode(p))
        c.close()
    },
}), { headers: { 'Content-Type': 'text/event-stream' } })
const line = (o) => `data: ${JSON.stringify(o)}\n\n`
const requests = []
globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    requests.push(body)
    if (body.messages.at(-1).role === 'tool') return sse([line({ choices: [{ delta: { content: 'It is ' } }] }), line({ choices: [{ delta: { content: '14.' }, finish_reason: 'stop' }] }), 'data: [DONE]\n\n'])
    const first = line({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'calculate', arguments: '{"expre' } }] } }] })
    const second = line({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'ssion":"2+3*4"}' } }] }, finish_reason: 'tool_calls' }] })
    return sse([first.slice(0, 25), first.slice(25) + second.slice(0, 10), second.slice(10), 'data: [DONE]\n\n'])
}
const events = []
const text = await runAgent({ provider, cred, model: 'm', messages: [{ role: 'user', content: 'what is 2+3*4' }], maxTokens: 100, useTools: true, browser: false,
    signal: new AbortController().signal, emit: (e) => events.push(e) })
assert.equal(text, 'It is 14.')
assert.deepEqual(events.filter((e) => e.type.startsWith('tool')).map((e) => [e.type, e.name ?? e.ok]), [['tool_start', 'calculate'], ['tool_end', true]])
assert.equal(events.find((e) => e.type === 'tool_end').preview, '14')
assert.equal(requests[1].messages.at(-1).content, '14', 'tool result sent back to the model')
assert.ok(requests[0].tools.some((t) => t.function.name === 'wikipedia_search'))
assert.ok(!requests[0].tools.some((t) => t.function.name.startsWith('browser_')), 'browser tools only when enabled')

// A model that rejects tools gets one retry without them, with a notice.
let calls = 0
globalThis.fetch = async (url, init) => {
    calls++
    if (JSON.parse(init.body).tools) return new Response('{}', { status: 400 })
    return sse([line({ choices: [{ delta: { content: 'plain answer' } }] }), 'data: [DONE]\n\n'])
}
const notices = []
assert.equal(await runAgent({ provider, cred, model: 'm', messages: [{ role: 'user', content: 'hi' }], maxTokens: 100, useTools: true, browser: false,
    signal: new AbortController().signal, emit: (e) => e.type === 'notice' && notices.push(e) }), 'plain answer')
assert.equal(calls, 2)
assert.equal(notices.length, 1)

// Stop: aborting the signal ends the run with an AbortError and cancels the upstream request.
let upstreamSignal
globalThis.fetch = async (url, init) => {
    upstreamSignal = init.signal
    // Like a real fetch body: stays open until the request's signal aborts, then errors.
    return new Response(new ReadableStream({
        start(c) {
            c.enqueue(new TextEncoder().encode(line({ choices: [{ delta: { content: 'partial' } }] })))
            init.signal.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')), { once: true })
        },
    }))
}
const stop = new AbortController()
const run = runAgent({ provider, cred, model: 'm', messages: [{ role: 'user', content: 'hi' }], maxTokens: 100, useTools: false, browser: false,
    signal: stop.signal, emit: () => {} })
setTimeout(() => stop.abort(), 50)
await assert.rejects(run, (e) => e.name === 'AbortError')
assert.equal(upstreamSignal.aborted, true, 'upstream request cancelled')

// read_webpage re-checks every redirect hop: a public page redirecting to a private address is refused.
const { BASE_TOOLS } = await import('./tools.js')
const readPage = BASE_TOOLS.find((t) => t.name === 'read_webpage')
const hops = []
globalThis.fetch = async (url) => {
    hops.push(String(url))
    return new Response('', { status: 302, headers: { Location: 'http://127.0.0.1:3080/secret' } })
}
await assert.rejects(readPage.run({ url: 'http://93.184.215.14/' }, { signal: AbortSignal.timeout(5000) }), /private, local and internal/)
assert.deepEqual(hops, ['http://93.184.215.14/'], 'the private hop was never requested')

// Anthropic: the streaming tool loop through the official SDK (it uses the global fetch, stubbed here).
const anthropicRequests = []
const sseEvents = (events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } })
const start = { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-test', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 0 } } }
globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    anthropicRequests.push(body)
    const toolResultTurn = Array.isArray(body.messages.at(-1).content)
    if (toolResultTurn) return sseEvents([
        start,
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'It is 14.' } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 4 } },
        { type: 'message_stop' },
    ])
    return sseEvents([
        start,
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Checking. ' } },
        { type: 'content_block_stop', index: 0 },
        { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'calculate', input: {} } },
        { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"expression":' } },
        { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"2+3*4"}' } },
        { type: 'content_block_stop', index: 1 },
        { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 20 } },
        { type: 'message_stop' },
    ])
}
const aEvents = []
const aText = await runAgent({ provider: findProvider('anthropic'), cred: { key: 'sk-ant-test' }, model: 'claude-test',
    messages: [{ role: 'user', content: 'what is 2+3*4' }], maxTokens: 1024, useTools: true, browser: false,
    signal: new AbortController().signal, emit: (e) => aEvents.push(e) })
assert.equal(aText, 'Checking. It is 14.')
assert.deepEqual(aEvents.filter((e) => e.type === 'tool_end').map((e) => e.preview), ['14'])
const second = anthropicRequests[1].messages
assert.equal(second[1].role, 'assistant')
assert.ok(second[1].content.some((b) => b.type === 'tool_use' && b.id === 'toolu_1'), 'assistant turn sent back unchanged')
assert.deepEqual(second[2].content, [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '14', is_error: false }])
assert.ok(anthropicRequests[0].stream === true && anthropicRequests[0].tools.some((t) => t.name === 'calculate' && t.input_schema))

// Skills: /name applies even with tools off; load_skill returns the body (and supporting files) when tools are on.
const skills = [{ name: 'haiku', description: 'Answer in a haiku', body: 'Always answer as a 5-7-5 haiku.', files: { 'ref.md': 'syllables' } }]
assert.deepEqual(invokedSkills([{ role: 'user', content: '/haiku tell me about rain' }, { role: 'assistant', content: 'x' }, { role: 'user', content: 'more' }], skills), ['haiku'], 'stays active later in the chat')
assert.deepEqual(invokedSkills([{ role: 'user', content: '/unknown hi' }], skills), [])
assert.ok(systemPrompt([], skills, ['haiku']).includes('5-7-5 haiku'), 'forced skill body in the prompt without tools')
assert.ok(!systemPrompt([], skills, []).includes('5-7-5'), 'not forced, not loaded')
let sawPrompt
globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    sawPrompt ??= body.messages[0].content
    if (body.messages.at(-1).role === 'tool') return sse([line({ choices: [{ delta: { content: body.messages.at(-1).content } }] }), 'data: [DONE]\n\n'])
    return sse([line({ choices: [{ delta: { tool_calls: [{ index: 0, id: 's1', function: { name: 'load_skill', arguments: '{"name":"haiku","file":"ref.md"}' } }] }, finish_reason: 'tool_calls' }] }), 'data: [DONE]\n\n'])
}
const skillText = await runAgent({ provider, cred, model: 'm', messages: [{ role: 'user', content: 'hi' }], maxTokens: 100, useTools: true, browser: false, skills,
    signal: new AbortController().signal, emit: () => {} })
assert.equal(skillText, 'syllables')
assert.ok(sawPrompt.includes('- haiku: Answer in a haiku'), 'skill listed for the model')

// Images: text-only messages stay plain strings; image messages become each API's content parts.
const png = 'data:image/png;base64,iVBORw0KGgo='
let oaBody
globalThis.fetch = async (url, init) => {
    oaBody = JSON.parse(init.body)
    return sse([line({ choices: [{ delta: { content: 'A cat.' } }] }), 'data: [DONE]\n\n'])
}
await runAgent({ provider, cred, model: 'm', maxTokens: 100, useTools: false, browser: false, signal: new AbortController().signal, emit: () => {},
    messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'yo' }, { role: 'user', content: 'what is this', images: [png] }] })
assert.equal(oaBody.messages[1].content, 'hi', 'text-only stays a string')
assert.deepEqual(oaBody.messages[3].content, [{ type: 'text', text: 'what is this' }, { type: 'image_url', image_url: { url: png } }])
globalThis.fetch = async () => new Response('bad', { status: 400 })
await assert.rejects(runAgent({ provider, cred, model: 'm', maxTokens: 100, useTools: false, browser: false, signal: new AbortController().signal, emit: () => {},
    messages: [{ role: 'user', content: '', images: [png] }] }), /may not accept images/)
let anBody
globalThis.fetch = async (url, init) => {
    anBody = JSON.parse(init.body)
    return new Response([start, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'A cat.' } }, { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } }, { type: 'message_stop' }]
        .map((e) => `event: ${e.type}
data: ${JSON.stringify(e)}

`).join(''), { headers: { 'content-type': 'text/event-stream' } })
}
await runAgent({ provider: findProvider('anthropic'), cred: { key: 'sk-ant-test' }, model: 'claude-test', maxTokens: 100, useTools: false, browser: false,
    signal: new AbortController().signal, emit: () => {}, messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'yo' }, { role: 'user', content: 'what', images: [png] }] })
assert.equal(anBody.messages[0].content, 'hi')
assert.deepEqual(anBody.messages[2].content, [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } }, { type: 'text', text: 'what' }])

console.log('agent check passed')
