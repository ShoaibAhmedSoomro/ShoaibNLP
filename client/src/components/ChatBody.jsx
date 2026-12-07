import { useEffect, useMemo, useRef, useState } from 'react'
import Lenis from 'lenis'
import 'lenis/dist/lenis.css'
import { ArrowIcon, ShuffleIcon, SuggestionIcon, CheckIcon, CopyIcon, ExpandIcon, FailIcon, InfoIcon, KeyIcon, ProviderLogo, RetryIcon, SpinnerIcon, ToolIcon, ToolsIcon } from './Icons'
import { groupParts } from '../stream'
import { AttachmentList } from './ChatInput'
import { pickSuggestions } from '../suggestions'


// The empty-state entrance plays once per page load, not on every new chat.
let pageLoaded = false

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// The signature move: a gold rule draws around the pending reply as real time passes.
const Pending = ({ since, model, provider }) => {
  const rectRef = useRef(null)
  const timeRef = useRef(null)

  useEffect(() => {
    let frame
    const tick = () => {
      const seconds = (Date.now() - since) / 1000
      // Fast at first, then slower, so long waits still look alive; the exact time is in the label.
      rectRef.current?.style.setProperty('stroke-dashoffset', String(100 * Math.exp(-seconds / 5)))
      if (timeRef.current) timeRef.current.textContent = `${seconds.toFixed(1)}s`
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [since])

  return (
    <div className="pending msg-fade">
      <svg className="pending-rule" aria-hidden="true">
        <rect ref={rectRef} x="0.75" y="0.75" rx="9" pathLength="100" />
      </svg>
      {provider && <span className="pending-logo"><ProviderLogo id={provider} size={14} /></span>}
      <span className="pending-label" role="status">Waiting for {model ?? 'the model'}</span>
      <span className="pending-time" ref={timeRef} aria-hidden="true" />
    </div>
  )
}

const CopyButton = ({ text }) => {
  const [state, setState] = useState('idle') // idle | copied | failed
  useEffect(() => {
    if (state === 'idle') return
    const t = setTimeout(() => setState('idle'), 1600)
    return () => clearTimeout(t)
  }, [state])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch (e) {
      console.warn('Copy failed', e)
      setState('failed')
    }
  }

  return (
    <button type="button" className="msg-action" data-state={state} onClick={copy} aria-label="Copy reply">
      <span className="swap" key={state}>{state === 'copied' ? <CheckIcon /> : <CopyIcon />}</span>
      <span aria-live="polite">{{ idle: 'Copy', copied: 'Copied', failed: 'Couldn’t copy' }[state]}</span>
    </button>
  )
}

const EmptyState = ({ model, onPick, canPick, setupNeeded, toolsOn, onOpenSettings }) => {
  const [first] = useState(!pageLoaded)
  // A fresh set each new chat; follows the Tools switch; "More ideas" deals another set.
  const [deal, setDeal] = useState(0)
  const picks = useMemo(() => pickSuggestions(toolsOn), [toolsOn, deal])
  useEffect(() => { pageLoaded = true }, [])
  return (
  <div className={`empty${first ? " first-load" : ""}`}>
    <h2 className={`empty-title${first ? " msg-enter first-load" : ""}`}>What are we working on?</h2>
    <p className="empty-sub msg-enter-support">
      {setupNeeded
        ? 'Connect an AI provider to start.'
        : <>Ask anything. Replies come from {model ?? 'the model you choose'}, and chats stay on this device.</>}
    </p>
    {setupNeeded && (
      <div className="setup-note msg-enter-support">
        <KeyIcon />
        <p>Add your own API key for any provider (OpenAI, Anthropic, Gemini, Groq and more) in Settings. It stays in this browser; the server never stores it.</p>
        <button type="button" className="btn btn-primary" onClick={onOpenSettings}>Open Settings</button>
      </div>
    )}
    <ul className="suggestions msg-enter-support" aria-label="Suggestions">
      {picks.map(({ icon, text }) => (
        <li key={text}>
          <button type="button" className="suggestion" disabled={!canPick} onClick={() => onPick(text)}>
            <span className="suggestion-icon"><SuggestionIcon name={icon} /></span>
            <span className="suggestion-text">{text}</span>
            <span className="suggestion-arrow"><ArrowIcon /></span>
          </button>
        </li>
      ))}
    </ul>
    <button type="button" className="more-ideas msg-enter-support" onClick={() => setDeal((d) => d + 1)}>
      <ShuffleIcon />
      More ideas
    </button>
  </div>
  )
}

// Tool steps between text segments. Expanded while the reply streams; a collapsed summary once saved.
const ToolSteps = ({ steps, live }) => {
  const running = steps.some((s) => s.status === 'running')
  const failed = steps.filter((s) => s.status === 'failed').length
  return (
    <details className="steps" open={live || undefined}>
      <summary className="steps-summary">
        <ToolsIcon />
        <span>{running ? 'Working…' : `Used ${steps.length} tool${steps.length > 1 ? 's' : ''}`}{failed ? ` · ${failed} failed` : ''}</span>
        <ExpandIcon className="steps-chevron" />
      </summary>
      <ol className="steps-list">
        {steps.map((s) => (
          <li key={s.id} className="step" data-status={s.status}>
            <span className="step-icon"><ToolIcon name={s.name} /></span>
            <span className="step-label">{s.label}</span>
            <span className="step-status" aria-label={s.status}>
              {s.status === 'running' ? <SpinnerIcon className="spin" /> : s.status === 'done' ? <CheckIcon /> : <FailIcon />}
            </span>
            {(s.preview || s.error) && (
              <details className="step-detail">
                <summary>{s.error ? 'Why it failed' : 'Result'}</summary>
                <pre>{s.error || s.preview}</pre>
              </details>
            )}
          </li>
        ))}
      </ol>
    </details>
  )
}

const AiMessage = ({ m, live }) => {
  const groups = groupParts(m.parts ?? [{ type: 'text', text: m.message }])
  const lastText = groups.findLastIndex((g) => g.type === 'text')
  return (
    <>
      {groups.map((g, i) => (g.type === 'tools'
        ? <ToolSteps key={i} steps={g.steps} live={live} />
        : <p key={i} className="reply">{g.text}{live && i === lastText && i === groups.length - 1 && <span className="caret" aria-hidden="true" />}</p>))}
      {m.notices?.map((n, i) => <p key={`n${i}`} className="notice"><InfoIcon />{n}</p>)}
      {!live && (
        <div className="msg-meta">
          {m.model && <span className="msg-model">{m.provider && <ProviderLogo id={m.provider} size={13} />}{m.modelName ?? m.model}</span>}
          {m.ms != null && <span className="num">{(m.ms / 1000).toFixed(1)}s</span>}
          {m.message && <CopyButton text={m.message} />}
        </div>
      )}
    </>
  )
}

const ChatBody = ({ messages, live, liveModel, modelLabel, onRetry, onPick, canPick, setupNeeded, toolsOn, onOpenSettings }) => {
  const wrapperRef = useRef(null)
  const contentRef = useRef(null)
  const bottomRef = useRef(null)
  const lenisRef = useRef(null)
  const firstScroll = useRef(true)
  const lastCount = useRef(messages.length)
  // Only errors that arrive while this chat is open fade in; history never replays an entrance.
  const seenCount = useRef(messages.length)

  // Lenis gives the conversation its weighted, smooth scroll; skipped for reduced motion.
  useEffect(() => {
    if (reduceMotion()) return
    const lenis = new Lenis({ wrapper: wrapperRef.current, content: contentRef.current, autoRaf: true, lerp: 0.12 })
    lenisRef.current = lenis
    return () => {
      lenis.destroy()
      lenisRef.current = null
    }
  }, [])

  // Follow the conversation: jump on first open, follow your own message and the streaming reply,
  // but leave you alone if you scrolled up to read.
  const liveSize = live ? live.parts.reduce((n, p) => n + (p.text?.length ?? 1), live.parts.length) : -1
  useEffect(() => {
    const first = firstScroll.current
    firstScroll.current = false
    const justSent = messages.length > lastCount.current && messages.at(-1)?.sender === 'user'
    lastCount.current = messages.length
    const w = wrapperRef.current
    const farFromBottom = w.scrollHeight - w.clientHeight - w.scrollTop > 200
    if (!first && !justSent && farFromBottom) return
    if (lenisRef.current) {
      lenisRef.current.resize()
      lenisRef.current.scrollTo(bottomRef.current, { immediate: first || live != null, duration: 0.35 })
    } else {
      bottomRef.current?.scrollIntoView({ block: 'end' })
    }
  }, [messages.length, liveSize]) // eslint-disable-line react-hooks/exhaustive-deps

  const last = messages.length - 1
  const runningStep = live?.parts.findLast((p) => p.type === 'tool' && p.status === 'running')

  return (
    <div className="chat-scroll" ref={wrapperRef}>
      <div className="chat-content" ref={contentRef}>
        {messages.length === 0 && !live ? (
          <EmptyState model={modelLabel} onPick={onPick} canPick={canPick} setupNeeded={setupNeeded} toolsOn={toolsOn} onOpenSettings={onOpenSettings} />
        ) : (
          <ol className="messages">
            {messages.map((m, i) => (
              <li key={i} className={`msg msg-${m.sender}${m.error ? ' msg-error' : ''}${m.error && i >= seenCount.current ? ' msg-fade' : ''}`}>
                {m.sender === 'user' ? (
                  <>
                    {m.attachments?.length > 0 && <AttachmentList items={m.attachments} />}
                    {m.message && <p className="bubble">{m.message}</p>}
                  </>
                ) : m.error ? (
                  <div className="error-block" role="alert">
                    <p>{m.message}</p>
                    {i === last && onRetry && (
                      <button type="button" className="msg-action" onClick={onRetry}>
                        <RetryIcon />
                        <span>Try again</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <AiMessage m={m} />
                )}
              </li>
            ))}
            {live && (
              <li className="msg msg-ai" aria-busy="true">
                {live.parts.length === 0
                  ? <Pending since={live.startedAt} model={liveModel} provider={live.provider} />
                  : <AiMessage m={live} live />}
              </li>
            )}
          </ol>
        )}
        <p className="sr-only" aria-live="polite">{runningStep ? runningStep.label : live?.parts.length ? 'Writing the reply' : ''}</p>
        <div ref={bottomRef} className="bottom-spacer" />
      </div>
    </div>
  )
}

export default ChatBody
