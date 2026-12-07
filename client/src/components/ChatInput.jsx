import { useLayoutEffect, useRef, useState } from 'react'
import { MAX_ATTACHMENTS, MAX_TEXT, readAttachment } from '../attachments'
import { AttachIcon, CloseIcon, FileIcon, ImageOffIcon, SendIcon, SkillIcon, SpinnerIcon, StopIcon, ToolsIcon } from './Icons'

const toolsTitle = (info) => [
  'Lets the AI use tools on its own: date and time, a calculator, Wikipedia, reading web pages',
  ', web search (with a Tavily or Brave key)',
  info?.browser === 'local' ? ' and a private browser on this computer' : ' and a hosted browser (with a Browserless token)',
  '.',
].join('')

// Thumbnails and file chips, in the composer (removable) and on sent messages.
export const AttachmentList = ({ items, onRemove }) => (
  <ul className="attachments" aria-label="Attachments">
    {items.map((a, i) => (
      <li key={i} className={`attachment attachment-${a.kind}`} title={a.name}>
        {a.kind === 'image' && a.data ? <img src={a.data} alt={a.name} /> : (
          <>
            {a.kind === 'image' ? <ImageOffIcon /> : <FileIcon />}
            <span className="attachment-name">{a.name}{a.lost ? ' (not saved)' : ''}</span>
          </>
        )}
        {onRemove && (
          <button type="button" className="attachment-remove" aria-label={`Remove ${a.name}`} onClick={() => onRemove(i)}><CloseIcon /></button>
        )}
      </li>
    ))}
  </ul>
)

const ChatInput = ({ sendMessage, busy, onStop, disabled, disabledHint, toolsOn, onToggleTools, toolInfo, skills = [] }) => {
  const [value, setValue] = useState('')
  const [attachments, setAttachments] = useState([])
  const [reading, setReading] = useState(0)
  const [attachError, setAttachError] = useState('')
  const [dragging, setDragging] = useState(false)
  const ref = useRef(null)
  const fileRef = useRef(null)
  const canSend = (value.trim() !== '' || attachments.length > 0) && !reading && !busy && !disabled
  // Typing "/" at the start lists matching skills, like Claude Code's slash commands.
  const slash = value.match(/^\/([a-z0-9:-]*)$/)?.[1]
  const matches = slash === undefined ? [] : skills.filter((s) => s.name.startsWith(slash)).slice(0, 6)
  const useSkill = (name) => {
    setValue(`/${name} `)
    ref.current.focus()
  }

  // Grow with the text up to the CSS max-height.
  useLayoutEffect(() => {
    const el = ref.current
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])

  const addFiles = async (files) => {
    setAttachError('')
    const room = MAX_ATTACHMENTS - attachments.length
    if (files.length > room) setAttachError(`Up to ${MAX_ATTACHMENTS} attachments per message.`)
    const picked = files.slice(0, Math.max(0, room))
    if (!picked.length) return
    setReading((n) => n + picked.length)
    const results = await Promise.allSettled(picked.map(readAttachment))
    setReading((n) => n - picked.length)
    const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value)
    const textSize = (list) => list.reduce((n, a) => n + (a.text?.length ?? 0), 0)
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) setAttachError(failed.reason.message)
    setAttachments((list) => {
      const next = [...list, ...ok].slice(0, MAX_ATTACHMENTS)
      if (textSize(next) <= MAX_TEXT) return next
      setAttachError(`Attached text files can total ${MAX_TEXT.toLocaleString()} characters per message.`)
      return [...list, ...ok.filter((a) => a.kind === 'image')].slice(0, MAX_ATTACHMENTS)
    })
  }

  const submit = () => {
    if (!canSend) return
    sendMessage(value.trim(), attachments)
    setValue('')
    setAttachments([])
    setAttachError('')
    ref.current.focus()
  }

  return (
    <form className="composer-wrap" onSubmit={(e) => { e.preventDefault(); submit() }}>
      {matches.length > 0 && (
        <ul className="slash-menu" aria-label="Skills">
          {matches.map((s) => (
            <li key={s.name}>
              <button type="button" className="slash-item" onClick={() => useSkill(s.name)}>
                <SkillIcon />
                <span className="slash-name">/{s.name}</span>
                <span className="slash-desc">{s.description}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={`composer${dragging ? ' composer-drop' : ''}`}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true) } }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles([...e.dataTransfer.files]) }}>
        {(attachments.length > 0 || reading > 0) && (
          <div className="composer-attachments">
            <AttachmentList items={attachments} onRemove={(i) => setAttachments((list) => list.filter((_, j) => j !== i))} />
            {reading > 0 && <span className="attachment-reading" role="status"><SpinnerIcon className="spin" /> Reading…</span>}
          </div>
        )}
        <div className="composer-row">
          <button type="button" className="icon-btn attach-btn" aria-label="Attach images, PDFs or text files" title="Attach images, PDFs or text files (or drop or paste them)"
            disabled={attachments.length >= MAX_ATTACHMENTS} onClick={() => fileRef.current.click()}>
            <AttachIcon />
          </button>
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => { addFiles([...e.target.files]); e.target.value = '' }} />
          <textarea
            ref={ref}
            rows={1}
            aria-label="Message"
            placeholder={busy ? 'Replying… you can type your next message' : disabled ? disabledHint : 'Ask anything'}
            value={value}
            autoFocus
            onChange={(e) => setValue(e.target.value)}
            onPaste={(e) => {
              // Office apps put a picture of the selection beside the text: a paste with text stays a text paste.
              const files = [...e.clipboardData.files]
              if (files.length && !e.clipboardData.types.includes('text/plain')) {
                e.preventDefault()
                addFiles(files)
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Tab' && matches.length) {
                e.preventDefault()
                useSkill(matches[0].name)
                return
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="composer-actions">
            <button type="button" className="tools-toggle" aria-pressed={toolsOn} onClick={onToggleTools} title={toolsTitle(toolInfo)}>
              <ToolsIcon />
              <span>Tools</span>
            </button>
            {busy ? (
              <button type="button" className="send send-stop" onClick={onStop} aria-label="Stop the reply">
                <StopIcon />
              </button>
            ) : (
              <button type="submit" className="send" disabled={!canSend} aria-label="Send message">
                <SendIcon />
              </button>
            )}
          </div>
        </div>
      </div>
      {attachError && <p className="form-error composer-error" role="alert">{attachError}</p>}
      <p className="composer-hint">
        <kbd>Enter</kbd> to send · <kbd>Shift</kbd>+<kbd>Enter</kbd> new line · <kbd>/</kbd> skills · drop or paste files · Tools {toolsOn ? 'on' : 'off'}
      </p>
    </form>
  )
}

export default ChatInput
