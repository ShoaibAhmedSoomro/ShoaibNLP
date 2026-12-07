import { useEffect, useRef, useState } from 'react'
import { groupByDay } from '../sessions'
import { AppLogo, ChatIcon, CloseIcon, CreateIcon, PlusIcon, SettingsIcon, TrashIcon } from './Icons'
import ThemeSwitch from './ThemeSwitch'

const Sidebar = ({ sessions, activeId, open, onClose, onNew, onOpen, onDelete, onSettings, view, onView }) => {
  // Deleting is permanent, so the trash button asks once: a second click on "Delete" confirms.
  const [confirm, setConfirm] = useState(null) // { id, at }
  const closeRef = useRef(null)

  useEffect(() => {
    if (open) closeRef.current?.focus()
  }, [open])

  // Escape closes the drawer on small screens.
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const groups = groupByDay(sessions.filter((s) => s.messages.length))

  return (
    <>
      <div className="scrim" data-open={open} onClick={onClose} aria-hidden="true" />
      <nav id="chats" className="sidebar" data-open={open} aria-label="Chats">
        <div className="sidebar-head">
          <span className="wordmark"><AppLogo size={24} />ShoaibNLP</span>
          <button type="button" ref={closeRef} className="icon-btn close-btn" aria-label="Close chats" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <div className="view-switch" role="tablist" aria-label="Mode">
          <button type="button" role="tab" aria-selected={view === 'chat'} className="view-tab" onClick={() => onView('chat')}><ChatIcon /> Chat</button>
          <button type="button" role="tab" aria-selected={view === 'create'} className="view-tab" onClick={() => onView('create')}><CreateIcon /> Create</button>
        </div>

        <button type="button" className="new-chat" onClick={() => { onView('chat'); onNew() }}>
          <PlusIcon />
          New chat
        </button>

        <div className="chat-list">
          {groups.length === 0 && <p className="chat-list-empty">Your chats will be kept here, on this device.</p>}
          {groups.map((group) => (
            <section key={group.label}>
              <h2 className="chat-group">{group.label}</h2>
              <ul>
                {group.items.map((s) => (
                  <li key={s.id} className="chat-row" data-active={s.id === activeId}>
                    <button type="button" className="chat-link" onClick={() => { onView('chat'); onOpen(s.id) }}
                      aria-current={s.id === activeId ? 'page' : undefined}>
                      {s.title}
                    </button>
                    {confirm?.id === s.id ? (
                      <button type="button" className="chat-delete chat-delete-confirm" autoFocus
                        aria-label={`Confirm delete “${s.title}”`}
                        // Ignore the second half of a fast double-click on the trash icon.
                        onClick={() => Date.now() - confirm.at > 400 && onDelete(s.id)} onBlur={() => setConfirm(null)}>
                        Delete
                      </button>
                    ) : (
                      <button type="button" className="chat-delete" aria-label={`Delete “${s.title}”`} onClick={() => setConfirm({ id: s.id, at: Date.now() })}>
                        <TrashIcon />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <button type="button" className="sidebar-settings" onClick={onSettings}>
          <SettingsIcon />
          Settings
        </button>
        <div className="sidebar-foot">
          <span>By Shoaib Ahmed Soomro</span>
          <ThemeSwitch />
        </div>
      </nav>
    </>
  )
}

export default Sidebar
