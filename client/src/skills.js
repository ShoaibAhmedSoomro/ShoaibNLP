// Skills and plugins in Claude Code's format, kept in this browser.
// Skill: SKILL.md = YAML frontmatter (name, description) + markdown instructions, plus small supporting files.
// Plugin: a folder with .claude-plugin/plugin.json, skills/<name>/SKILL.md and commands/<name>.md.
// Scripts, hooks, agents and MCP servers inside plugins are listed as unsupported and never run.
import { unzipSync } from 'fflate'

export const NAME = /^[a-z0-9-]{1,64}$/
export const LIMITS = { skills: 40, description: 1536, body: 60000, file: 20000, files: 10 }
const TEXT_FILE = /\.(md|txt|json|ya?ml|csv|py|js|ts|sh|html|css|xml|toml)$/i

export const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)

// Minimal YAML frontmatter: `key: value`, quoted values, and `>` / `|` block scalars. Unknown keys are kept as strings.
export function parseFrontmatter(text) {
  const m = String(text).replace(/^﻿/, '').match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/)
  if (!m) return { meta: {}, body: String(text) }
  const meta = {}
  const lines = m[1].split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!kv) continue
    let value = kv[2].trim()
    if (value === '>' || value === '|' || value === '>-' || value === '|-') {
      const block = []
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || lines[i + 1].trim() === '')) block.push(lines[++i].trim())
      value = value.startsWith('>') ? block.join(' ').replace(/\s+/g, ' ').trim() : block.join('\n').trim()
    } else {
      value = value.replace(/^(['"])(.*)\1$/, '$2')
    }
    meta[kv[1]] = value
  }
  return { meta, body: m[2] }
}

// SKILL.md (or a command .md) -> { name, description, body }. Throws with a readable reason.
export function parseSkill(text, fallbackName) {
  const { meta, body } = parseFrontmatter(text)
  const name = slug(meta.name || fallbackName)
  if (!NAME.test(name)) throw new Error('A skill needs a name made of letters, numbers and dashes.')
  const firstLine = body.split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean) ?? ''
  const description = String(meta.description || firstLine).slice(0, LIMITS.description)
  if (!body.trim()) throw new Error(`Skill "${name}" has no instructions.`)
  if (body.length > LIMITS.body) throw new Error(`Skill "${name}" is longer than ${LIMITS.body.toLocaleString()} characters.`)
  return { name, description, body: body.trim() }
}

// files: [{ path, size, text: () => Promise<string> }] from a zip or a GitHub tree. Returns the plugins found.
export async function extractPlugins(files, fallbackName = 'plugin') {
  const manifests = files.filter((f) => /(^|\/)\.claude-plugin\/plugin\.json$/.test(f.path))
  const roots = manifests.length
    ? manifests.map((f) => ({ root: f.path.replace(/\.claude-plugin\/plugin\.json$/, ''), manifest: f }))
    : files.some((f) => /(^|\/)skills\/[^/]+\/SKILL\.md$/i.test(f.path)) ? [{ root: '', manifest: null }] : []
  const plugins = []
  for (const { root, manifest } of roots) {
    let info = {}
    if (manifest) {
      try {
        info = JSON.parse(await manifest.text())
      } catch {
        throw new Error(`${manifest.path} is not valid JSON.`)
      }
    }
    const name = slug(info.name || root.split('/').filter(Boolean).at(-1) || fallbackName)
    if (!NAME.test(name)) continue
    const inRoot = files.filter((f) => f.path.startsWith(root))
    const rel = (f) => f.path.slice(root.length)
    const skills = []
    const skipped = [] // one bad skill must not block the rest of the plugin
    for (const f of inRoot.filter((f) => /^skills\/[^/]+\/SKILL\.md$/i.test(rel(f)))) {
      const dir = rel(f).split('/')[1]
      let skill
      try {
        skill = parseSkill(await f.text(), dir)
      } catch (e) {
        skipped.push(`${dir} (${e.message.replace(/^Skill "[^"]+" /, '')})`)
        continue
      }
      const extra = inRoot.filter((g) => rel(g).startsWith(`skills/${dir}/`) && g !== f && TEXT_FILE.test(g.path) && g.size <= LIMITS.file).slice(0, LIMITS.files)
      skill.files = Object.fromEntries(await Promise.all(extra.map(async (g) => [rel(g).slice(`skills/${dir}/`.length), await g.text()])))
      skills.push(skill)
    }
    // Claude Code slash commands are prompt files too: install them as skills.
    for (const f of inRoot.filter((f) => /^commands\/[^/]+\.md$/i.test(rel(f)))) {
      let skill
      try {
        skill = parseSkill(await f.text(), rel(f).split('/')[1].replace(/\.md$/i, ''))
      } catch (e) {
        skipped.push(`${rel(f)} (${e.message})`)
        continue
      }
      if (!skills.some((s) => s.name === skill.name)) skills.push({ ...skill, files: {} })
    }
    const unsupported = [
      inRoot.some((f) => /^agents\//.test(rel(f))) && 'agents',
      inRoot.some((f) => /^hooks\//.test(rel(f))) && 'hooks',
      inRoot.some((f) => /^\.mcp\.json$/.test(rel(f))) && 'MCP servers',
      inRoot.some((f) => /\/scripts\/|^scripts\//.test(rel(f))) && 'scripts (kept as text, never run)',
      skipped.length > 0 && `skipped: ${skipped.join(', ')}`,
    ].filter(Boolean)
    plugins.push({
      name, version: String(info.version ?? ''), description: String(info.description ?? '').slice(0, 500),
      author: typeof info.author === 'string' ? info.author : info.author?.name ?? '',
      skills: skills.map((s) => ({ ...s, enabled: true })), unsupported,
    })
  }
  if (!plugins.length) throw new Error('No Claude Code plugin found (looked for .claude-plugin/plugin.json or skills/<name>/SKILL.md).')
  return plugins
}

// A .zip from Claude Code or GitHub. A single top-level folder is stripped.
export async function pluginsFromZip(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error('The zip is larger than 10 MB.')
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const paths = Object.keys(entries).filter((p) => !p.endsWith('/'))
  const top = paths[0]?.split('/')[0]
  const strip = top && paths.every((p) => p.startsWith(`${top}/`)) ? top.length + 1 : 0
  const decoder = new TextDecoder()
  return extractPlugins(paths.map((p) => ({ path: p.slice(strip), size: entries[p].length, text: async () => decoder.decode(entries[p]) })), file.name.replace(/\.zip$/i, ''))
}

// https://github.com/owner/repo[/tree/ref/path] -> plugins. Uses GitHub's API and raw files directly from the browser.
export async function pluginsFromGitHub(url) {
  const m = String(url).trim().match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^/]+)(?:\/(.*))?)?\/?$/)
  if (!m) throw new Error('Use a GitHub link like https://github.com/owner/repo or …/tree/main/path.')
  const [, owner, repo, refIn, sub = ''] = m
  const api = async (path) => {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}${path}`, { headers: { Accept: 'application/vnd.github+json' } })
    if (res.status === 404) throw new Error('That GitHub repository or folder was not found (private repos are not supported).')
    if (res.status === 403) throw new Error('GitHub rate limit reached. Try again in an hour, or upload a .zip instead.')
    if (!res.ok) throw new Error(`GitHub answered ${res.status}.`)
    return res.json()
  }
  const ref = refIn || (await api('')).default_branch
  const tree = await api(`/git/trees/${encodeURIComponent(ref)}?recursive=1`)
  const prefix = sub ? `${sub.replace(/\/+$/, '')}/` : ''
  const blobs = tree.tree.filter((t) => t.type === 'blob' && t.path.startsWith(prefix) && t.size < 200_000)
  const relevant = blobs.filter((t) => /(\.claude-plugin\/plugin\.json|SKILL\.md|commands\/[^/]+\.md)$/i.test(t.path) || /\/skills\/[^/]+\/[^/]+$|^skills\/[^/]+\/[^/]+$/.test(t.path.slice(prefix.length)))
  if (relevant.length > 300) throw new Error('This repository is too large to install from; point at the plugin folder instead.')
  const files = blobs.map((t) => ({
    path: t.path.slice(prefix.length),
    size: t.size,
    text: async () => {
      const res = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(ref)}/${t.path.split('/').map(encodeURIComponent).join('/')}`)
      if (!res.ok) throw new Error(`Could not download ${t.path}.`)
      return res.text()
    },
  }))
  const plugins = await extractPlugins(files, repo)
  return plugins.map((p) => ({ ...p, source: url.trim() }))
}

// ---------- storage ----------
const SKILLS_KEY = 'shoaibnlp.skills.v1'
const PLUGINS_KEY = 'shoaibnlp.plugins.v1'
const read = (key) => {
  try {
    const v = JSON.parse(localStorage.getItem(key))
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return null
  } catch {
    return 'Browser storage is full; remove a plugin or skill and try again.'
  }
}
export const loadSkills = () => read(SKILLS_KEY)
export const saveSkills = (skills) => write(SKILLS_KEY, skills)
export const loadPlugins = () => read(PLUGINS_KEY)
export const savePlugins = (plugins) => write(PLUGINS_KEY, plugins)

// What gets sent with a chat: enabled skills, plugin skills named "plugin:skill". Capped like the server.
export const activeSkills = (skills, plugins) =>
  [
    ...skills.filter((s) => s.enabled !== false),
    ...plugins.filter((p) => p.enabled !== false).flatMap((p) => p.skills.filter((s) => s.enabled !== false).map((s) => ({ ...s, name: `${p.name}:${s.name}` }))),
  ].slice(0, LIMITS.skills).map(({ name, description, body, files }) => ({ name, description, body, files: files ?? {} }))
