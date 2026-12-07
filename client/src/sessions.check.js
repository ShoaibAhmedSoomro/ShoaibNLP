// Self-check for the session helpers: `node src/sessions.check.js`
import assert from 'node:assert/strict'
import { addMessage, dropAfterLastUser, fitImages, groupByDay, newSession, saveSessions, titleFrom } from './sessions.js'
import { toApiMessages } from './attachments.js'

assert.equal(titleFrom('  hello\nworld'), 'hello')
assert.equal(titleFrom('x'.repeat(60)).length, 48)
assert.equal(titleFrom('   '), 'New chat')

let s = [newSession()]
const id = s[0].id
s = addMessage(s, id, { sender: 'user', message: 'First question' })
s = addMessage(s, id, { sender: 'user', message: 'Second' })
assert.equal(s[0].title, 'First question', 'title comes from the first user message only')
assert.equal(s[0].messages.length, 2)

s = addMessage(s, id, { sender: 'ai', message: 'partial answ' })
s = addMessage(s, id, { sender: 'ai', error: true, message: 'boom' })
s = dropAfterLastUser(s, id)
assert.equal(s[0].messages.length, 2, 'partial reply and error both dropped for retry')
assert.equal(s[0].messages.at(-1).sender, 'user')
assert.equal(dropAfterLastUser(s, id)[0].messages.length, 2, 'nothing after the user turn, nothing dropped')

const now = new Date(2026, 11, 2, 15).getTime()
const groups = groupByDay([{ id: 'a', updatedAt: now - 1000 }, { id: 'b', updatedAt: now - 86400000 * 2 }], now)
assert.deepEqual(groups.map((g) => g.label), ['Today', 'Earlier'])

console.log('sessions check passed')

// Model selection: keep a saved choice while available, otherwise fall back to the first ready provider.
const { resolveSelection } = await import('./selection.js')
const list = [
  { id: 'openai', configured: false, models: [] },
  { id: 'openrouter', configured: true, models: [{ id: 'a/b', name: 'A' }, { id: 'c/d', name: 'C' }] },
  { id: 'groq', configured: true, models: [], error: 'Groq rejected the API key.' },
]
assert.deepEqual(resolveSelection(list, { provider: 'openrouter', model: 'c/d' }), { provider: 'openrouter', model: 'c/d' })
assert.deepEqual(resolveSelection(list, { provider: 'openrouter', model: 'gone' }), { provider: 'openrouter', model: 'a/b' }, 'missing model falls back within provider')
assert.deepEqual(resolveSelection(list, { provider: 'openai', model: 'gpt-4o-mini' }), { provider: 'openrouter', model: 'a/b' }, 'unconfigured provider falls back')
assert.deepEqual(resolveSelection(list, { provider: 'groq', model: 'llama' }), { provider: 'groq', model: 'llama' }, 'keep choice when its list failed to load')
assert.equal(resolveSelection([{ id: 'openai', configured: false, models: [] }], null), null, 'nothing configured')
assert.equal(resolveSelection(undefined, null), null)
console.log('selection check passed')

// Streaming: events fold into ordered parts; a stopped reply keeps its text and marks running tools.
const { newLive, applyEvent, toMessage, groupParts, textOf } = await import('./stream.js')
let live = newLive('s1', 'ollama', 'm')
for (const e of [
  { type: 'text', delta: 'Let me ' }, { type: 'text', delta: 'check.' },
  { type: 'tool_start', id: 't1', name: 'calculate', label: 'Calculating' },
  { type: 'tool_end', id: 't1', ok: true, preview: '14' },
  { type: 'tool_start', id: 't2', name: 'wikipedia_search', label: 'Searching' },
  { type: 'text', delta: 'It is 14.' },
  { type: 'notice', message: 'heads up' },
]) live = applyEvent(live, e)
assert.deepEqual(live.parts.map((p) => p.type), ['text', 'tool', 'tool', 'text'])
assert.equal(textOf(live.parts), 'Let me check.It is 14.')
assert.deepEqual(groupParts(live.parts).map((g) => g.type + (g.steps ? g.steps.length : '')), ['text', 'tools2', 'text'])
const saved = toMessage(live, { stopped: true })
assert.equal(saved.parts[2].status, 'failed', 'running tool marked when stopped')
assert.deepEqual(saved.notices, ['heads up', 'Stopped.'])
console.log('stream check passed')

// Suggestions: four distinct picks, no tool prompts while tools are off.
const { pickSuggestions } = await import('./suggestions.js')
const off = pickSuggestions(false)
assert.equal(off.length, 4)
assert.equal(new Set(off.map((s) => s.text)).size, 4)
assert.ok(off.every((s) => !s.tools), 'no tool prompts when tools are off')
assert.ok(Array.from({ length: 30 }, () => pickSuggestions(true)).flat().some((s) => s.tools), 'tool prompts appear when tools are on')
console.log('suggestions check passed')

// Skills and plugins in Claude Code's format.
const { parseSkill, parseFrontmatter, extractPlugins, activeSkills } = await import('./skills.js')
const md = '---\nname: Code Review\ndescription: >\n  Review a diff for bugs\n  and risky changes.\nallowed-tools: Read\n---\n# Review\nCheck every changed line.'
const skill = parseSkill(md)
assert.equal(skill.name, 'code-review')
assert.equal(skill.description, 'Review a diff for bugs and risky changes.')
assert.ok(skill.body.startsWith('# Review'))
assert.equal(parseFrontmatter('no frontmatter').body, 'no frontmatter')
assert.throws(() => parseSkill('---\nname: x\n---\n'), /no instructions/)
assert.equal(parseSkill('# Title line\nDo it.', 'My Skill!').name, 'my-skill', 'name falls back to the folder')
const file = (path, text) => ({ path, size: text.length, text: async () => text })
const plugins = await extractPlugins([
  file('plugins/reviewer/.claude-plugin/plugin.json', JSON.stringify({ name: 'reviewer', version: '1.2.0', description: 'Reviews', author: { name: 'A' } })),
  file('plugins/reviewer/skills/diff/SKILL.md', '---\ndescription: Diff review\n---\nLook at the diff.'),
  file('plugins/reviewer/skills/diff/checklist.md', '- tests'),
  file('plugins/reviewer/commands/ship.md', '---\ndescription: Ship it\n---\nRun the release steps.'),
  file('plugins/reviewer/hooks/hooks.json', '{}'),
  file('README.md', 'x'),
])
assert.equal(plugins.length, 1)
assert.deepEqual(plugins[0].skills.map((s) => s.name), ['diff', 'ship'])
assert.deepEqual(plugins[0].skills[0].files, { 'checklist.md': '- tests' })
assert.deepEqual(plugins[0].unsupported, ['hooks'])
assert.equal(plugins[0].author, 'A')
await assert.rejects(extractPlugins([file('README.md', 'x')]), /No Claude Code plugin/)
const sent = activeSkills([{ name: 'mine', description: 'd', body: 'b', enabled: true }, { name: 'off', body: 'b', enabled: false }], [{ ...plugins[0], enabled: true }])
assert.deepEqual(sent.map((s) => s.name), ['mine', 'reviewer:diff', 'reviewer:ship'])
console.log('skills check passed')

// Plugin .zip upload: a GitHub-style archive with one top folder.
const { zipSync, strToU8 } = await import('fflate')
const { pluginsFromZip } = await import('./skills.js')
const zip = zipSync({
  'repo-main/.claude-plugin/plugin.json': strToU8(JSON.stringify({ name: 'zipped', version: '0.2.0' })),
  'repo-main/skills/summarise/SKILL.md': strToU8('---\nname: summarise\ndescription: Summarise text\n---\nKeep it short.'),
})
const zipped = await pluginsFromZip(new File([zip], 'repo-main.zip'))
assert.deepEqual([zipped[0].name, zipped[0].version, zipped[0].skills[0].name], ['zipped', '0.2.0', 'summarise'])
console.log('zip check passed')

// One oversized skill is skipped and listed, not fatal for the whole plugin.
const partial = await extractPlugins([file('skills/ok/SKILL.md', 'Fine.'), file('skills/huge/SKILL.md', 'x'.repeat(60001))], 'repo')
assert.deepEqual(partial[0].skills.map((s) => s.name), ['ok'])
assert.ok(partial[0].unsupported.some((u) => u.startsWith('skipped: huge')))
console.log('partial plugin check passed')

// Attachments: text files inline, images newest-first within the budget, and a full store drops image data, not chats.
const img = (n) => 'data:image/jpeg;base64,' + 'A'.repeat(n)
const chat = [
  { sender: 'user', message: 'old', attachments: [{ kind: 'image', name: 'a.jpg', data: img(60) }] },
  { sender: 'ai', message: 'ok' },
  { sender: 'ai', error: true, message: 'boom' },
  { sender: 'user', message: '', attachments: [{ kind: 'text', name: 'n.md', text: 'hello' }, { kind: 'image', name: 'b.jpg', data: img(60) }] },
]
const api = toApiMessages(chat, 100)
assert.deepEqual(api.map((m) => m.role), ['user', 'assistant', 'user'], 'errors skipped, order kept')
assert.equal(api[2].content, '<file name="n.md">\nhello\n</file>')
assert.equal(api[2].images.length, 1, 'newest image kept')
assert.equal(api[0].images, undefined)
assert.match(api[0].content, /^old\n\n\[1 earlier image/)
assert.equal(toApiMessages([{ sender: 'user', message: '', attachments: [{ kind: 'image', name: 'x', lost: true }] }], 1e6)[0].content, '[an attached image is no longer available]')
const s2 = addMessage([{ ...newSession(), id: 'x' }], 'x', { sender: 'user', message: '', attachments: [{ kind: 'image', name: 'cat.png', data: img(10) }] })
assert.equal(s2[0].title, 'cat.png', 'title from the attachment when there is no text')
const stored = {}
const fullStore = { setItem: (k, v) => { if (v.includes('base64')) throw new Error('quota'); stored[k] = v } }
saveSessions(s2, fullStore)
const back = JSON.parse(Object.values(stored)[0])
assert.deepEqual(back[0].messages[0].attachments, [{ kind: 'image', name: 'cat.png', lost: true }], 'chat kept, image data dropped')
// Count and text budgets: the server allows 20 images and 300,000 characters per request.
const many = Array.from({ length: 25 }, (_, i) => ({ sender: 'user', message: `m${i}`, attachments: [{ kind: 'image', name: 'x', data: img(10) }] }))
assert.equal(toApiMessages(many, 1e6).flatMap((m) => m.images ?? []).length, 20, 'at most 20 images sent')
assert.ok(toApiMessages(many, 1e6)[0].content.includes('not resent'), 'oldest images dropped')
const big = Array.from({ length: 4 }, (_, i) => ({ sender: 'user', message: `t${i}`, attachments: [{ kind: 'text', name: `f${i}.txt`, text: 'x'.repeat(90_000) }] }))
const bigApi = toApiMessages(big, 0)
assert.ok(bigApi.reduce((n, m) => n + m.content.length, 0) < 300_000, 'text stays under the server cap')
assert.match(bigApi[0].content, /\[file f0\.txt not resent/, 'oldest file dropped first')
assert.ok(bigApi[3].content.includes('x'.repeat(90_000)), 'newest file kept')
// Storage headroom: the oldest chat loses its image data first.
const oldChat = { id: 'old', updatedAt: 1, messages: [{ sender: 'user', message: '', attachments: [{ kind: 'image', name: 'o', data: img(500) }] }] }
const newChat = { id: 'new', updatedAt: 2, messages: [{ sender: 'user', message: '', attachments: [{ kind: 'image', name: 'n', data: img(500) }] }] }
const fitted = fitImages([newChat, oldChat], 900)
assert.ok(fitted.find((s) => s.id === 'old').messages[0].attachments[0].lost, 'oldest stripped')
assert.ok(fitted.find((s) => s.id === 'new').messages[0].attachments[0].data, 'newest kept')
console.log('attachments check passed')
