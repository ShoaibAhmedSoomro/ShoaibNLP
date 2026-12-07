// Browser tool: a headless, throwaway browser the agent can drive (open, read, click, type, press, back).
// Safety limits:
// - fresh profile per run (no cookies, no saved logins), no downloads, dialogs dismissed;
// - ALL browser traffic goes through a local filtering proxy (navigations, every redirect hop, subresources,
//   WebSockets), which refuses private, loopback and link-local addresses and connects to the IP it checked;
// - WebRTC can't bypass the proxy; password, payment and one-time-code fields are refused.
import { chromium } from 'playwright-core'
import dns from 'node:dns/promises'
import http from 'node:http'
import net from 'node:net'
import { ToolError, isPrivateAddress } from './tools.js'

const KEYS = new Set(['Enter', 'Tab', 'Escape', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'PageDown', 'PageUp', 'Home', 'End', 'Backspace', 'Space'])
const SENSITIVE = /pass|pwd|card|cc-|cvv|cvc|iban|ssn|security.?code|otp|one.?time/i

// Resolves a host to one public IP, or null if any of its addresses is private.
const resolvePublic = async (host) => {
    const h = host.replace(/^\[|\]$/g, '')
    const addresses = net.isIP(h) ? [h] : (await dns.lookup(h, { all: true }).catch(() => [])).map((a) => a.address)
    return addresses.length && !addresses.some(isPrivateAddress) ? addresses[0] : null
}

const splitHostPort = (s, fallback) => {
    const m = s.match(/^\[([^\]]+)\](?::(\d+))?$/) || s.match(/^([^:]+)(?::(\d+))?$/)
    return m ? [m[1], Number(m[2] || fallback)] : [null, 0]
}

// Hosted browser (deployed mode): Browserless over CDP. The token is the visitor's own.
const REMOTE_URL = 'wss://production-sfo.browserless.io/chromium'

export class BrowserSession {
    constructor(env, remoteToken) {
        this.env = env
        this.remoteToken = remoteToken
        this.browser = null
        this.page = null
        this.proxy = null
        this.sockets = new Set()
        this.targets = new Map() // host -> Promise<ip | null>, resolved once per run
        this.resolve = resolvePublic // swappable in tests
        this.closed = false
    }

    target(host) {
        if (!this.targets.has(host)) this.targets.set(host, this.resolve(host).catch(() => null))
        return this.targets.get(host)
    }

    track(socket) {
        this.sockets.add(socket)
        socket.on('close', () => this.sockets.delete(socket))
        socket.on('error', () => socket.destroy())
        return socket
    }

    // The filtering forward proxy. HTTPS and wss go through CONNECT tunnels, so the browser's own TLS reaches the site.
    async startProxy() {
        const server = http.createServer(async (req, res) => {
            let url
            try {
                url = new URL(req.url)
            } catch {
                return res.writeHead(400).end()
            }
            const ip = url.protocol === 'http:' ? await this.target(url.hostname) : null
            if (!ip) return res.writeHead(403, { 'Content-Type': 'text/plain' }).end('Blocked by ShoaibNLP: private or local address')
            const headers = { ...req.headers }
            delete headers['proxy-connection']
            const upstream = http.request({ host: ip, port: url.port || 80, method: req.method, path: url.pathname + url.search, headers }, (r) => {
                res.writeHead(r.statusCode, r.headers)
                r.pipe(res)
            })
            upstream.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end()))
            req.pipe(upstream)
        })
        const tunnel = async (req, socket, head, fallbackPort, preamble) => {
            this.track(socket)
            const [host, port] = splitHostPort(preamble ? new URL(req.url).host : req.url, fallbackPort)
            const ip = host && (await this.target(host))
            if (!ip) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
            const upstream = this.track(net.connect(port, ip, () => {
                if (preamble) upstream.write(preamble)
                else socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
                if (head?.length) upstream.write(head)
                upstream.pipe(socket)
                socket.pipe(upstream)
            }))
            upstream.on('error', () => socket.destroy())
        }
        server.on('connect', (req, socket, head) => tunnel(req, socket, head, 443))
        // Plain ws:// upgrades: replay the request to the checked IP.
        server.on('upgrade', (req, socket, head) => {
            const url = new URL(req.url)
            const lines = Object.entries(req.headers).filter(([k]) => k !== 'proxy-connection').map(([k, v]) => `${k}: ${v}`)
            tunnel(req, socket, head, 80, `${req.method} ${url.pathname}${url.search} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`)
        })
        server.on('connection', (s) => this.track(s))
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
        this.proxy = server
        return server.address().port
    }

    // Remote: the hosted browser runs on the service's network, so the local filtering proxy doesn't apply there.
    async startRemote() {
        try {
            this.browser = await chromium.connectOverCDP(`${this.env.BROWSERLESS_URL || REMOTE_URL}?token=${encodeURIComponent(this.remoteToken)}`, { timeout: 15000 })
        } catch {
            throw new ToolError('could not connect to the hosted browser (check your Browserless token)') // the URL carries the token: never echo it
        }
        if (this.closed) {
            await this.close()
            throw new ToolError('the run was stopped')
        }
        const context = await this.browser.newContext({ acceptDownloads: false, serviceWorkers: 'block', viewport: { width: 1280, height: 860 } })
        context.on('page', (p) => {
            this.page = p
            p.on('dialog', (d) => d.dismiss().catch(() => {}))
        })
        this.page = await context.newPage()
    }

    async start() {
        if (this.page) return
        if (this.closed) throw new ToolError('the run was stopped')
        if (this.remoteToken) return this.startRemote()
        const port = await this.startProxy()
        const channels = [this.env.BROWSER_CHANNEL, 'msedge', 'chrome'].filter(Boolean)
        let lastError
        for (const channel of channels) {
            try {
                this.browser = await chromium.launch({
                    channel,
                    headless: true,
                    // "<-loopback>" removes Chrome's built-in proxy bypass for localhost, so local addresses hit the filter too.
                    proxy: { server: `http://127.0.0.1:${port}`, bypass: '<-loopback>' },
                    args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
                })
                break
            } catch (e) {
                lastError = e
            }
        }
        if (!this.browser) throw new ToolError(`no browser could start (${lastError?.message.split('\n')[0]})`)
        // Stopped while the browser was starting: close it now instead of leaving it running.
        if (this.closed) {
            await this.close()
            throw new ToolError('the run was stopped')
        }
        const context = await this.browser.newContext({ acceptDownloads: false, serviceWorkers: 'block', viewport: { width: 1280, height: 860 } })
        context.on('page', (p) => {
            this.page = p // follow new tabs/popups
            p.on('dialog', (d) => d.dismiss().catch(() => {}))
        })
        this.page = await context.newPage()
    }

    async settle() {
        await this.page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {})
        await this.page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {})
    }

    // Title, URL, visible text and numbered interactive elements the model can act on.
    async snapshot() {
        const data = await this.page.evaluate(() => {
            const sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [contenteditable=true]'
            const visible = (el) => {
                const r = el.getBoundingClientRect()
                const s = getComputedStyle(el)
                return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
            }
            document.querySelectorAll('[data-agent-ref]').forEach((el) => el.removeAttribute('data-agent-ref'))
            const items = []
            for (const el of document.querySelectorAll(sel)) {
                if (items.length >= 80 || !visible(el)) continue
                const ref = items.length + 1
                el.setAttribute('data-agent-ref', String(ref))
                const label = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('title')
                    || el.getAttribute('name') || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 80)
                const kind = el.getAttribute('role') || (el.tagName === 'INPUT' ? `input:${el.type}` : el.tagName.toLowerCase())
                items.push(`[${ref}] ${kind} "${label}"`)
            }
            return { title: document.title, text: (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').slice(0, 6000), items }
        })
        return `Title: ${data.title}\nURL: ${this.page.url()}\n\nPage text:\n${data.text}\n\nInteractive elements (use the number as ref):\n${data.items.join('\n') || '(none)'}`
    }

    element(ref) {
        if (!Number.isInteger(ref) || ref < 1 || ref > 200) throw new ToolError('ref must be a number from the latest page snapshot')
        return this.page.locator(`[data-agent-ref="${ref}"]`).first()
    }

    async open(url) {
        let parsed
        try {
            parsed = new URL(url)
        } catch {
            throw new ToolError('not a valid URL')
        }
        if (!/^https?:$/.test(parsed.protocol)) throw new ToolError('only http and https URLs are allowed')
        if (!(await this.target(parsed.hostname))) throw new ToolError('private, local and internal addresses are blocked')
        await this.start()
        await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch((e) => {
            throw new ToolError(`could not open the page (${e.message.split('\n')[0]})`)
        })
        await this.settle()
        return this.snapshot()
    }

    async ensure() {
        if (!this.page) throw new ToolError('no page is open yet; use browser_open first')
    }

    async click(ref) {
        await this.ensure()
        await this.element(ref).click({ timeout: 8000 }).catch(() => {
            throw new ToolError(`could not click element ${ref}; take a fresh snapshot with browser_read`)
        })
        await this.settle()
        return this.snapshot()
    }

    async type(ref, text, submit) {
        await this.ensure()
        const el = this.element(ref)
        const info = await el.evaluate((e) => [e.type, e.name, e.id, e.autocomplete, e.getAttribute('aria-label'), e.getAttribute('placeholder')].join(' ')).catch(() => null)
        if (info === null) throw new ToolError(`element ${ref} is gone; take a fresh snapshot with browser_read`)
        if (SENSITIVE.test(info)) throw new ToolError('typing into password, payment or one-time-code fields is not allowed; ask the user to do this step')
        await el.fill(text, { timeout: 8000 }).catch(() => {
            throw new ToolError(`could not type into element ${ref}`)
        })
        if (submit) await el.press('Enter')
        await this.settle()
        return this.snapshot()
    }

    async press(key) {
        await this.ensure()
        if (!KEYS.has(key)) throw new ToolError(`key must be one of: ${[...KEYS].join(', ')}`)
        await this.page.keyboard.press(key === 'Space' ? ' ' : key)
        await this.settle()
        return this.snapshot()
    }

    async back() {
        await this.ensure()
        await this.page.goBack({ timeout: 10000 }).catch(() => {})
        await this.settle()
        return this.snapshot()
    }

    async close() {
        this.closed = true
        const b = this.browser
        this.browser = null
        this.page = null
        await b?.close().catch(() => {})
        for (const s of this.sockets) s.destroy()
        this.proxy?.close()
        this.proxy = null
    }
}

// Tool definitions bound to one session (one per agent run).
export const browserTools = (session) => [
    {
        name: 'browser_open',
        description: 'Open a public web page in a headless browser and return its text and numbered interactive elements. Use for tasks that need clicking or typing; for just reading a page, read_webpage is faster.',
        parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
        label: (i) => `Opening ${i?.url ?? 'a page'} in the browser`,
        run: ({ url }) => session.open(String(url ?? '')),
    },
    {
        name: 'browser_read',
        description: 'Return a fresh snapshot of the current browser page (text and numbered interactive elements).',
        parameters: { type: 'object', properties: {} },
        label: () => 'Reading the browser page',
        run: () => session.ensure().then(() => session.snapshot()),
    },
    {
        name: 'browser_click',
        description: 'Click an interactive element by its number from the latest snapshot.',
        parameters: { type: 'object', properties: { ref: { type: 'integer' } }, required: ['ref'] },
        label: (i) => `Clicking element ${i?.ref ?? ''}`,
        run: ({ ref }) => session.click(ref),
    },
    {
        name: 'browser_type',
        description: 'Type text into an input by its number from the latest snapshot. Set submit to true to press Enter afterwards. Never use for passwords, payment details or personal data.',
        parameters: { type: 'object', properties: { ref: { type: 'integer' }, text: { type: 'string' }, submit: { type: 'boolean' } }, required: ['ref', 'text'] },
        label: (i) => `Typing “${String(i?.text ?? '').slice(0, 40)}”`,
        run: ({ ref, text, submit }) => {
            if (typeof text !== 'string' || text.length > 500) throw new ToolError('text must be up to 500 characters')
            return session.type(ref, text, submit === true)
        },
    },
    {
        name: 'browser_press',
        description: 'Press a key in the browser page: Enter, Tab, Escape, arrows, PageDown, PageUp, Home, End, Backspace, Space.',
        parameters: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] },
        label: (i) => `Pressing ${i?.key ?? 'a key'}`,
        run: ({ key }) => session.press(key),
    },
    {
        name: 'browser_back',
        description: 'Go back to the previous page in the browser.',
        parameters: { type: 'object', properties: {} },
        label: () => 'Going back',
        run: () => session.back(),
    },
]
