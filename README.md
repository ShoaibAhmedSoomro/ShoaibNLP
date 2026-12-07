<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="logos/export/logo-dark.svg">
  <img src="logos/export/logo.svg" alt="ShoaibNLP" width="420">
</picture>

A personal AI agent that talks to any model provider with your own API keys.<br>
Runs on your computer, or on Vercel as a public app where every visitor brings their own keys.

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React-19-111?logo=react&logoColor=white">
  <img alt="Vite 8" src="https://img.shields.io/badge/Vite-8-111?logo=vite&logoColor=white">
  <img alt="Express 5" src="https://img.shields.io/badge/Express-5-111?logo=express&logoColor=white">
  <img alt="Node 22.13+" src="https://img.shields.io/badge/Node-22.13%2B-111?logo=nodedotjs&logoColor=white">
  <img alt="Deploys on Vercel" src="https://img.shields.io/badge/Deploys_on-Vercel-111?logo=vercel&logoColor=white">
</p>

By Shoaib Ahmed Soomro (2K20/CSME/37)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img src="docs/screenshot-light.png" alt="The ShoaibNLP chat screen: a sidebar with Chat and Create, a prompt asking what we are working on, starter suggestions, and the message box">
</picture>

## What it does

| | |
|---|---|
| Models | 12 providers, 13 with Ollama when running locally, plus any OpenAI-compatible endpoint you add. Every model the provider lists for your key. |
| Replies | Stream in as they're written. |
| Tools | The AI decides when to use them, and every step shows live in the chat. |
| Skills and plugins | Installed in Claude Code's format, from a `SKILL.md`, a GitHub link or a `.zip`. |
| Create studio | Images, video, audio (speech, sound effects, music) and 3D models, with your own keys. |
| Attachments | Images, PDFs and text or code files, from the paperclip, drag and drop, or paste. |
| Themes | Light, dark, or follow the system. |

## Run locally

You need Node.js 22.13 or newer. The server uses Node's own `--watch` and `--env-file-if-exists`, so there is no nodemon or dotenv.

```powershell
cd server
npm install
npm run dev              # http://127.0.0.1:3080, restarts when a file changes
```

```powershell
cd client
npm install
npm run dev              # http://localhost:5173
```

Open **Settings** and add a key. `server/.env` is optional (see `server/.env.example`). Its keys are used only when you haven't added one in the app, and only on your own computer.

Both folders have an `.npmrc` with `min-release-age=14`, so `npm install` only picks package versions published at least two weeks ago. That gives a hijacked release time to be caught before it reaches you. To take an urgent fix sooner, add `--min-release-age=0` to that one install.

## How it works

```
client/ (React + Vite)                         server/ (Express)
  keys, skills, plugins in the browser  --->   POST /api/models  checks a key by listing its models
                                        --->   POST /api/chat    streams the reply; runs tools in a loop
                                        <---   NDJSON events: text, tool_start, tool_end, notice, done | error
```

### Bring your own key

Visitors add keys in **Settings → Providers**. Pressing Connect lists that provider's models with the key, which proves the key works, and only then saves it.

- Keys stay in the visitor's browser: `localStorage` when "Remember keys on this device" is on, otherwise the tab's `sessionStorage`.
- Each request carries only the key it needs, in the request body. The server uses it for that request and stores nothing.

### Providers

OpenAI, Anthropic, Google Gemini, xAI, Groq, Mistral, DeepSeek, Together AI, Fireworks, Cerebras, Perplexity and OpenRouter. Locally there's also Ollama, plus any number of custom OpenAI-compatible endpoints (LM Studio, vLLM, gateways). Anthropic goes through the official `@anthropic-ai/sdk`; the rest use the OpenAI-compatible API through `fetch`.

### Tools

Turned on with the Tools toggle in the message box:

- date and time
- a calculator (a parser, never `eval`)
- Wikipedia
- reading a web page
- web search, with a Tavily or Brave key from **Settings → Tools**
- a browser: the installed Edge or Chrome when local, or Browserless with the visitor's token when deployed

### Skills

Skills (**Settings → Skills**) are Claude Code-style instructions: a name, a description and markdown. You can create, edit, enable, delete, or import them from a `SKILL.md`.

- The AI sees the list and loads a skill's instructions with `load_skill` when a task matches.
- Typing `/name` at the start of a message applies a skill for the whole chat. Typing `/` lists the matches.

### Plugins

**Settings → Plugins** installs real Claude Code plugins from a GitHub link or a `.zip`.

- A plugin is a folder with `.claude-plugin/plugin.json`, `skills/<name>/SKILL.md` and `commands/<name>.md`. Marketplace repositories install each plugin they contain.
- Their skills and commands become skills named `plugin:skill`.
- Hooks, agents, MCP servers and scripts are listed as not supported and never run.
- GitHub installs happen entirely in the browser, through GitHub's API and raw file host.

### Attachments

- Images go to the model as images, so pick a vision model. They are downscaled to 1280 px JPEGs and saved with the chat. If browser storage fills up, the image data is dropped and the chat is kept.
- Text files and the text of PDFs are added to the message. PDF text is read in the browser with pdf.js, which loads only when a PDF is attached. Scanned PDFs have no text to read, and long ones are cut off at 100,000 characters with a note.
- Long chats resend images newest first within about 3 MB and leave older ones out with a note to the model.

## Create studio

Switch the sidebar to **Create**. Pick a type, a provider and a model, write a prompt (add an input image where supported), and press Generate.

- Fast providers return the file directly.
- Slow ones (video, 3D, FLUX, fal and Replicate) start a job that the browser polls every 3 seconds. You can leave the page; polling resumes when you come back.
- Results are saved in the browser's IndexedDB, so they stay on this device. Each can be downloaded or deleted.
- 3D models open in an interactive viewer: Google's `<model-viewer>`, loaded only when needed, with its decoders served locally from `/decoders`.

| Type | Providers (as of 2026-12-02) |
|---|---|
| Image | OpenAI (GPT Image 2.x), Google Gemini (Nano Banana), xAI (Grok Imagine), Together AI (FLUX.1), Stability AI (Stable Image Core), Black Forest Labs (FLUX.2), fal, Replicate |
| Video | Runway (text to video, image to video), fal (e.g. Veo 3), Replicate |
| Audio | OpenAI speech, ElevenLabs (speech with your voices, sound effects, music), Google Gemini speech, fal (Stable Audio), Replicate (e.g. MusicGen) |
| 3D | Meshy (text or image), Tripo (text), Stability AI (Stable Fast 3D / Point Aware 3D from an image), fal (TRELLIS from an image) |

- fal and Replicate accept any model id you type, so one key each opens thousands of models.
- The model picker is the same one chat uses, with each provider's logo. A key icon marks providers without a key, and "Open Settings" goes straight to adding one. For fal and Replicate, type any model id in the search box and pick "Use …".
- All keys live in **Settings → Providers**. OpenAI, Gemini, xAI and Together reuse their chat key; the others are under "Image, video, audio and 3D". Replicate and ElevenLabs keys are checked when saved, the rest on first use.
- Left out because the APIs have shut down: OpenAI Sora and `gpt-image-1`, Google Veo 3.1 previews and Imagen.
- Replicate and Tripo files download through `POST /api/media/download`, because Replicate needs the key and Tripo links expire in minutes. Only those providers' file hosts are allowed.
- Fast results come back as base64, which can exceed Vercel's 4.5 MB response limit for very large files. Slow jobs return links instead.

## Local vs deployed

| | Local (`npm run dev` on your computer) | Deployed (Vercel, `VERCEL` set) |
|---|---|---|
| Keys | Visitor keys; `server/.env` keys fill in when none is given (the app key wins) | Visitor keys only; server env keys are ignored |
| Providers | All, plus Ollama | All except Ollama |
| Custom endpoints | May be on localhost | Public addresses only, no redirects |
| Browser tool | Installed Edge/Chrome behind a filtering proxy | Browserless with the visitor's token |
| Limits | 12 tool steps, 5 min per reply | 8 tool steps, 4 min per reply (Vercel Hobby stops at 5 min) |
| Network guard | Server only answers `localhost`/`127.0.0.1` Host names | Same-origin only |

## Deploy to Vercel

1. Push the repository to GitHub and import it in Vercel.
2. Set **Root Directory** to `server`. Keep "Include files outside the root directory in the Build Step" on, because the build uses `../client`.
3. Deploy. Vercel detects the Express app (`server/index.js` exports it). `vercel.json` builds the client into `server/public`, which Vercel serves from its CDN, and adds the security headers.
4. Add a Firewall rate-limit rule for `/api/chat` (see below).

No environment variables are needed. Don't add provider keys to Vercel: deployed mode ignores them, so visitors can never spend yours.

> [!IMPORTANT]
> Anyone can use the deployed app with their own keys, but each reply runs on your Vercel function, for up to 4 minutes and 8 tool steps. Before going public, add a **Vercel Firewall rate-limit rule** (one is included on Hobby) for `/api/chat`, for example 20 requests per minute per IP.

## Safety limits

- **Keys** are never logged, never put in URLs and never returned by the server. Provider error messages are replaced by short ones of our own. Tool keys are sent only when Tools is on.
  - In the browser, keys are stored unencrypted. This site's origin and its Content-Security-Policy are what protect them.
- **Cross-site requests:** POSTs from other sites are refused (Origin check), and only JSON is accepted, so plain HTML forms can't post.
- **Content-Security-Policy:** `server/vercel.json` blocks third-party scripts and framing, since visitor keys live in the page. Skill, plugin and model text is always shown as plain text.
  - Generated media comes from many provider CDNs, so images, audio, video and network requests may load from any `https:` host.
  - Scripts are same-origin only, with WebAssembly allowed for the 3D decoders.
- **Media jobs:** job tokens come back from the browser, so every polling URL inside one is checked against that provider's own hosts.
- **Network access:** tools and custom endpoints check that a host resolves only to public addresses (not private, local or cloud-metadata ones) before connecting. Read-a-page checks every redirect hop.
  - Known gap: read-a-page and custom endpoints look the address up again when connecting, so a hostile DNS server could swap it in between (DNS rebinding).
  - The local browser sends all its traffic through a filtering proxy. It connects only to IPs it has checked, and WebRTC can't bypass it.
  - The hosted browser runs on Browserless's network, so that guard doesn't apply there.
- **The browser tool** uses a throwaway profile, refuses password, payment and one-time-code fields, and accepts no downloads. It can still click and submit other forms on public sites; only its instructions hold it back there.
- **Skills** are trusted instructions you chose to install. Install plugins only from sources you trust.

## Project layout

| Path | Purpose |
|------|---------|
| `client/src/App.jsx` | Layout, chat state, sending, picker list built from the catalog and your keys |
| `client/src/vault.js` | Your keys in browser storage, per-request key selection |
| `client/src/skills.js` | SKILL.md parsing, plugin extraction (zip and GitHub), skill storage |
| `client/src/attachments.js` | Reading images, PDFs and text files; fitting them into each request |
| `client/src/components/Settings.jsx` | Settings dialog: Providers, Tools, Skills, Plugins |
| `client/src/components/` | Also `Sidebar`, `ChatBody`, `ChatInput` (with the `/` skill menu), `ModelPicker`, `ThemeSwitch`, `Icons` |
| `client/src/stream.js`, `suggestions.js`, `sessions.js`, `selection.js` | Stream parts, starter prompts, chats, model choice |
| `client/src/components/Create.jsx`, `Model3D.jsx`, `client/src/gallery.js` | Create studio, 3D viewer, IndexedDB gallery |
| `client/public/decoders/` | Draco and Basis decoders for 3D models (copied from three.js) |
| `server/index.js` | Routes under `/api`, request validation, local/deployed mode, Host/Origin guards; exports the app for Vercel |
| `server/providers.js` | Provider table, per-request credentials, model listing |
| `server/agent.js` | Streaming tool loop for both adapters, skills in the prompt and `load_skill` |
| `server/tools.js`, `server/browser.js` | Tools, URL guard, local and hosted browser |
| `server/media.js` | Image, video, audio and 3D providers, job polling, download allowlist |
| `server/vercel.json` | Vercel build and security headers |
| `logos/` | The logo: concepts, iterations and exported SVG/PNG files |

## Testing

- `node src/sessions.check.js` in `client/`: chats, model fallback, stream events, suggestions, SKILL.md parsing, plugin extraction, zip install and attachments.
- `npm run check` in `server/`: media providers (validation, job-token host checks, download allowlist, instant/queued/progress/bytes flows), model filtering, request and skill validation, credentials (deployed mode ignores server keys), custom-URL refusal, no shared model lists between keys, the calculator, the address guard, streaming tool calls, Stop, skills, and a deployed-mode HTTP pass. It runs offline.
- `npm test` in `server/` (server running): the health check, plus `POST /` with `{}` returns 400.

## Stack

React 19, Vite 8, TanStack Query 5, Lenis and lucide-react in `client/`, styled with plain CSS. Express 5, `@anthropic-ai/sdk` and `playwright-core` in `server/`. pdf.js reads PDFs, and Google's `<model-viewer>` (on three.js) shows 3D models.
