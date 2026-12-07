# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Anyone who opens the deployed app (on Vercel) and brings their own AI provider keys, plus the owner, Shoaib Ahmed Soomro, running it locally. They use it as a daily AI assistant on desktop and phone browsers: quick questions, tool-using tasks, saved conversations, their own skills and plugins.

## Product Purpose
A personal chat front end for many AI providers (OpenAI, Anthropic, Google Gemini, xAI, Groq, Mistral, DeepSeek, OpenRouter, Ollama), run on each visitor's own keys (kept in their browser, sent per request, never stored on the server) through a small Express server that is also a Vercel function. Success means it opens fast, makes clear what the assistant is doing at each moment, and keeps conversations around.

## Positioning
A public, bring-your-own-key agent: no accounts, no stored keys, Claude Code-compatible skills and plugins. It makes no claims about users or usage.

## Operating Context
- The client posts the whole conversation as user/assistant turns to `POST /` with the chosen provider and model; the server calls that provider (`MAX_TOKENS`, default 1024). `GET /providers` returns each provider's chat models, fetched live and cached for 10 minutes.
- Replies stream as NDJSON events. Real states: waiting, writing, using a tool (each step running, done or failed), finished, stopped, failed. With Tools on, the model can call: date/time, calculator, Wikipedia, read a web page, web search (with a Tavily or Brave key) and a headless browser.
- The API key in `server/.env` is currently revoked (as of 2026-12-02), so live replies cannot be checked until it is replaced.

## Capabilities and Constraints
- Provider and model chosen by the user in the app; a provider is usable once its key is in `server/.env`. Media generation (image, video, audio, 3D) runs in the Create studio with the visitor's own keys; results stay in their browser. Chat messages can carry images, PDFs (their text) and text files; no hidden reasoning display. Tool steps are shown exactly as they run; the UI must not imply abilities the backend lacks.
- Stack: React 19 + Vite 8 + plain CSS (own reset in `index.css`) + TanStack Query 5 + Lenis + lucide-react in `client/`; Express 5 (Node ≥22.13) + `@anthropic-ai/sdk` + fetch (OpenAI-compatible APIs) + `playwright-core` (installed Edge/Chrome) in `server/`.
- Name may change freely (user's answer). Currently "ShoaibNLP".

## Brand Commitments
None binding. The old header credit "Shoaib NLP by Shoaib Ahmed Soomro (2K20/CSME/37)" may be dropped or moved.

## Evidence on Hand
No testimonials, metrics or users beyond the owner. Do not fabricate any.

## Product Principles
1. Honest state: show exactly what the assistant is doing (waiting, failed, done) and nothing it isn't.
2. Daily-use speed: frequent actions are instant; motion never makes the user wait.
3. The conversation is the content; chrome stays quiet.

## Accessibility & Inclusion
Keyboard-operable (Enter to send, focus visible), labelled controls, respects `prefers-reduced-motion`.
