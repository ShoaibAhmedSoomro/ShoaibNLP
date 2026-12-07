// Agent tools. Every tool validates its own input (model output is untrusted) and returns a capped string.
import dns from 'node:dns/promises'
import net from 'node:net'

const UA = 'ShoaibNLP/1.0 (self-hosted personal assistant)'
export const RESULT_CAP = 12000
const cap = (s, n = RESULT_CAP) => (s.length > n ? `${s.slice(0, n)}\n…[truncated]` : s)
const str = (v, name, max = 500) => {
    if (typeof v !== 'string' || !v.trim() || v.length > max) throw new ToolError(`"${name}" must be text up to ${max} characters`)
    return v.trim()
}
export class ToolError extends Error {}

// ---------- URL guard: public http(s) only ----------
const v4ToInt = (ip) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0)
const inV4 = (ip, cidr) => {
    const [base, bits] = cidr.split('/')
    const mask = bits === '0' ? 0 : (0xffffffff << (32 - Number(bits))) >>> 0
    return ((v4ToInt(ip) & mask) >>> 0) === ((v4ToInt(base) & mask) >>> 0)
}
const BLOCKED_V4 = ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24',
    '192.0.2.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3']

export function isPrivateAddress(ip) {
    if (net.isIPv4(ip)) return BLOCKED_V4.some((c) => inV4(ip, c))
    if (!net.isIPv6(ip)) return true
    const a = ip.toLowerCase()
    const mapped = a.match(/^(?:0*:)*:?(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/) // ::ffff:1.2.3.4 and ::1.2.3.4
    if (mapped) return isPrivateAddress(mapped[1])
    if (a.startsWith('::')) return true // unspecified, loopback, IPv4-mapped/compatible (any hex form)
    if (!a.includes('::') && a.split(':').slice(0, 5).every((h) => /^0*$/.test(h))) return true // expanded forms of the same
    return /^(f[cd]|fe[89ab]|ff|64:ff9b:|2002:)/.test(a) // ULA, link-local, multicast, NAT64, 6to4
}

// Parses and checks a URL; resolves the host and rejects private, loopback and link-local targets.
// shortcut: checks DNS once before fetching, so a hostile DNS server could rebind between check and connect;
// pin the resolved address with a custom undici dispatcher if this ever faces untrusted users.
export async function checkUrl(raw) {
    let url
    try {
        url = new URL(raw)
    } catch {
        throw new ToolError('not a valid URL')
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ToolError('only http and https URLs are allowed')
    if (url.username || url.password) throw new ToolError('URLs with credentials are not allowed')
    const host = url.hostname.replace(/^\[|\]$/g, '')
    const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((r) => r.address)
    if (!addresses.length) throw new ToolError(`could not resolve ${host}`)
    if (addresses.some(isPrivateAddress)) throw new ToolError('private, local and internal addresses are blocked')
    return url
}

// ---------- calculator: recursive-descent parser, no eval ----------
const FUNCS = { sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, sin: Math.sin, cos: Math.cos,
    tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, log: Math.log10, ln: Math.log, exp: Math.exp,
    min: Math.min, max: Math.max, pow: Math.pow }
const CONSTS = { pi: Math.PI, e: Math.E }

export function calculate(expression) {
    const src = str(expression, 'expression', 300).replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/')
    const tokens = src.match(/\d*\.?\d+(?:e[+-]?\d+)?|[a-z]+|[-+*/%^(),]/gi)
    if (!tokens || tokens.join('') !== src) throw new ToolError('the expression has characters I cannot read')
    let i = 0
    const peek = () => tokens[i]
    const next = () => tokens[i++]
    const expect = (t) => {
        if (next() !== t) throw new ToolError(`expected "${t}"`)
    }
    const expr = () => {
        let v = term()
        while (peek() === '+' || peek() === '-') v = next() === '+' ? v + term() : v - term()
        return v
    }
    const term = () => {
        let v = power()
        while (peek() === '*' || peek() === '/' || peek() === '%') {
            const op = next(), r = power()
            v = op === '*' ? v * r : op === '/' ? v / r : v % r
        }
        return v
    }
    const power = () => {
        const base = unary()
        return peek() === '^' ? (next(), base ** power()) : base // right-associative
    }
    const unary = () => (peek() === '-' ? (next(), -unary()) : peek() === '+' ? (next(), unary()) : primary())
    const primary = () => {
        const t = next()
        if (t === undefined) throw new ToolError('the expression ends too early')
        if (t === '(') {
            const v = expr()
            expect(')')
            return v
        }
        if (/^\d|^\./.test(t)) return Number(t)
        const name = t.toLowerCase()
        if (name in CONSTS) return CONSTS[name]
        if (name in FUNCS) {
            expect('(')
            const args = [expr()]
            while (peek() === ',') next(), args.push(expr())
            expect(')')
            return FUNCS[name](...args)
        }
        throw new ToolError(`unknown name "${t}"`)
    }
    const value = expr()
    if (i !== tokens.length) throw new ToolError(`unexpected "${tokens[i]}"`)
    if (!Number.isFinite(value)) throw new ToolError('the result is not a finite number')
    return value
}

// ---------- HTML to readable text ----------
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }
export const decode = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m)
export const htmlToText = (html) =>
    decode(html
        .replace(/<(script|style|noscript|svg|template|head)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<\/?(p|div|section|article|li|h[1-6]|br|tr|header|footer|main|ul|ol|table|blockquote|pre)\b[^>]*>/gi, '\n')
        .replace(/<[^>]+>/g, ' '))
        .replace(/[ \t\f\v\r]+/g, ' ')
        .replace(/\n\s*\n+/g, '\n\n')
        .trim()

// Fetch with manual redirects (each hop re-checked), a size cap and a timeout.
async function fetchPublic(raw, signal, maxBytes = 2_000_000) {
    let url = await checkUrl(raw)
    for (let hop = 0; hop < 5; hop++) {
        const res = await fetch(url, { redirect: 'manual', signal, headers: { 'User-Agent': UA, Accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.5' } })
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
            url = await checkUrl(new URL(res.headers.get('location'), url).href)
            continue
        }
        if (!res.ok) throw new ToolError(`the page answered ${res.status}`)
        const type = res.headers.get('content-type') || ''
        if (!/text\/|json|xml/.test(type)) throw new ToolError(`this is not a text page (${type.split(';')[0] || 'unknown type'})`)
        const reader = res.body.getReader()
        const chunks = []
        let size = 0
        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            size += value.length
            if (size > maxBytes) {
                reader.cancel()
                break
            }
            chunks.push(value)
        }
        return { url: url.href, type, body: Buffer.concat(chunks).toString('utf8') }
    }
    throw new ToolError('too many redirects')
}

const getJson = async (url, signal, init = {}) => {
    const res = await fetch(url, { ...init, signal, headers: { 'User-Agent': UA, ...init.headers } })
    if (!res.ok) throw new ToolError(`the service answered ${res.status}`)
    return res.json()
}

// ---------- the tools ----------
// Each: name, description, parameters (JSON Schema), label(input) for the UI, run(input, { signal }) -> string.
export const BASE_TOOLS = [
    {
        name: 'get_datetime',
        description: 'Get the current date and time, optionally in an IANA timezone such as "Asia/Karachi" or "Europe/London".',
        parameters: { type: 'object', properties: { timezone: { type: 'string', description: 'IANA timezone name' } } },
        label: (i) => `Checking the time${i?.timezone ? ` in ${i.timezone}` : ''}`,
        run: async ({ timezone } = {}) => {
            const timeZone = timezone ? str(timezone, 'timezone', 60) : Intl.DateTimeFormat().resolvedOptions().timeZone
            let formatted
            try {
                formatted = new Intl.DateTimeFormat('en-GB', { timeZone, dateStyle: 'full', timeStyle: 'long' }).format(new Date())
            } catch {
                throw new ToolError(`unknown timezone "${timeZone}"`)
            }
            return JSON.stringify({ timezone: timeZone, local: formatted, utc: new Date().toISOString() })
        },
    },
    {
        name: 'calculate',
        description: 'Evaluate an arithmetic expression exactly. Supports + - * / % ^, parentheses, pi, e and sqrt, abs, round, floor, ceil, sin, cos, tan, asin, acos, atan, log (base 10), ln, exp, min, max, pow.',
        parameters: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] },
        label: (i) => `Calculating ${i?.expression ?? ''}`.trim(),
        run: async ({ expression }) => String(calculate(expression)),
    },
    {
        name: 'wikipedia_search',
        description: 'Search English Wikipedia. Returns matching article titles with short descriptions.',
        parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
        label: (i) => `Searching Wikipedia for “${i?.query ?? ''}”`,
        run: async ({ query }, { signal }) => {
            const q = encodeURIComponent(str(query, 'query', 200))
            const data = await getJson(`https://en.wikipedia.org/w/rest.php/v1/search/page?q=${q}&limit=5`, signal)
            const pages = (data.pages ?? []).map((p) => ({ title: p.title, description: p.description, excerpt: htmlToText(p.excerpt || '') }))
            return pages.length ? JSON.stringify(pages) : 'No Wikipedia articles matched.'
        },
    },
    {
        name: 'wikipedia_article',
        description: 'Read the text of an English Wikipedia article by its exact title (use wikipedia_search first if unsure).',
        parameters: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
        label: (i) => `Reading Wikipedia: ${i?.title ?? ''}`,
        run: async ({ title }, { signal }) => {
            const t = encodeURIComponent(str(title, 'title', 200))
            const data = await getJson(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&formatversion=2&titles=${t}`, signal)
            const page = data.query?.pages?.[0]
            if (!page || page.missing || !page.extract) throw new ToolError(`no article titled "${title}"`)
            return cap(`${page.title}\nhttps://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}\n\n${page.extract}`, 8000)
        },
    },
    {
        name: 'read_webpage',
        description: 'Fetch a public web page and return its readable text. Only public http(s) addresses work.',
        parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
        label: (i) => `Reading ${i?.url ?? 'a web page'}`,
        run: async ({ url }, { signal }) => {
            const page = await fetchPublic(str(url, 'url', 2000), signal)
            const title = page.body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
            const text = /html/.test(page.type) ? htmlToText(page.body) : page.body
            return cap(`${title ? `${decode(title.trim())}\n` : ''}${page.url}\n\n${text}`)
        },
    },
]

// keys: { tavily, brave } from the visitor (or the server env in local mode).
export const searchTool = (keys = {}) => {
    if (!keys.tavily && !keys.brave) return null
    return {
        name: 'web_search',
        description: 'Search the web. Returns the top results with titles, URLs and snippets. Use read_webpage to read a result in full.',
        parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
        label: (i) => `Searching the web for “${i?.query ?? ''}”`,
        run: async ({ query }, { signal }) => {
            const q = str(query, 'query', 300)
            const results = keys.tavily
                ? (await getJson('https://api.tavily.com/search', signal, {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${keys.tavily}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ query: q, max_results: 5 }),
                })).results?.map((r) => ({ title: r.title, url: r.url, snippet: r.content }))
                : (await getJson(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=5`, signal, {
                    headers: { 'X-Subscription-Token': keys.brave, Accept: 'application/json' },
                })).web?.results?.map((r) => ({ title: r.title, url: r.url, snippet: htmlToText(r.description || '') }))
            return results?.length ? cap(JSON.stringify(results)) : 'No results.'
        },
    }
}
