// Chat attachments: images (sent to the model as images) and text files (inlined into the message).
// An attachment is { kind: 'image', name, data } (a JPEG data URL) or { kind: 'text', name, text }.

export const MAX_ATTACHMENTS = 6
export const MAX_TEXT = 100_000 // characters of attached text per message
const MAX_SENT_IMAGES = 20 // the server's per-request limit
const TEXT_BUDGET = 250_000 // attached text resent per request; the server caps the whole chat at 300,000 characters
const MAX_IMAGE_FILE = 20 * 1024 * 1024
const IMAGE_SIDE = 1280 // longest side after downscaling: readable by vision models, small enough to keep in chats

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|yaml|yml|toml|ini|cfg|conf|env\.example|log|html?|css|scss|less|js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|kts|swift|c|h|cc|cpp|hpp|cs|php|sh|bash|zsh|ps1|bat|sql|graphql|gql|vue|svelte|astro|r|lua|pl|dart|scala|ex|exs|tex|srt|vtt|diff|patch)$/i
const isText = (file) => file.type.startsWith('text/') || /json|xml|yaml|javascript|typescript|x-sh|sql/.test(file.type) || TEXT_EXT.test(file.name)

// Downscales to a JPEG on a white background (transparent PNGs would otherwise turn black).
async function toJpeg(file) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, IMAGE_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.85)
}

// A PDF's text, page by page, cut off at MAX_TEXT with a note. pdf.js is large, so it loads only when a PDF is attached.
// shortcut: text only; scanned pages and pictures in a PDF are not read. Render pages to images if that's needed.
async function pdfText(file) {
  const [pdfjs, { default: workerSrc }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() })
  let doc
  try {
    doc = await task.promise
  } catch (e) {
    throw new Error(e?.name === 'PasswordException' ? `${file.name} is password-protected.` : `${file.name} couldn't be read as a PDF.`)
  }
  try {
    let text = ''
    let read = 0
    while (read < doc.numPages && text.length < MAX_TEXT) {
      const { items } = await (await doc.getPage(++read)).getTextContent()
      text += `${items.map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : '')).join('')}\n\n`
    }
    text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    if (!text) throw new Error(`${file.name} has no text to read (it may be scanned).`)
    if (text.length <= MAX_TEXT - 200 && read === doc.numPages) return text
    return `${text.slice(0, MAX_TEXT - 200)}\n\n[Cut off: this PDF has ${doc.numPages} pages and only the first part fits.]`
  } finally {
    task.destroy() // frees the worker's copy of the document
  }
}

// File -> attachment. Throws an Error whose message can be shown as is.
export async function readAttachment(file) {
  if (file.type.startsWith('image/') && file.type !== 'image/svg+xml') {
    if (file.size > MAX_IMAGE_FILE) throw new Error(`${file.name} is over 20 MB.`)
    try {
      return { kind: 'image', name: file.name || 'image.jpg', data: await toJpeg(file) }
    } catch {
      throw new Error(`${file.name} couldn't be read as an image.`)
    }
  }
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return { kind: 'text', name: file.name, text: await pdfText(file) }
  if (!isText(file)) throw new Error(`${file.name} isn't an image or a text file.`)
  const text = await file.text()
  if (text.length > MAX_TEXT) throw new Error(`${file.name} is over ${MAX_TEXT.toLocaleString()} characters.`)
  return { kind: 'text', name: file.name, text }
}

const fileBlock = (a) => `<file name="${a.name.replace(/"/g, '')}">\n${a.text}\n</file>`

// Chat messages -> API messages. Text files go inline after the message, images beside it. Both are kept newest
// first while they fit (imageBudget in characters, plus fixed text and count budgets); older ones are left out with a
// note, so long chats with many attachments still fit the server's limits.
export function toApiMessages(messages, imageBudget) {
  let left = imageBudget
  let textLeft = TEXT_BUDGET
  let countLeft = MAX_SENT_IMAGES
  const out = []
  for (const m of [...messages].reverse()) {
    if (m.error) continue
    const user = m.sender === 'user'
    const files = user ? (m.attachments ?? []).filter((a) => a.kind === 'text') : []
    let content = [m.message?.trim(), ...files.map((a) => {
      const block = fileBlock(a)
      if (block.length > textLeft) return `[file ${a.name} not resent to save space]`
      textLeft -= block.length
      return block
    })].filter(Boolean).join('\n\n')
    const images = user ? (m.attachments ?? []).filter((a) => a.kind === 'image' && a.data).map((a) => a.data) : []
    const kept = images.filter((d) => (d.length <= left && countLeft > 0 ? ((left -= d.length), countLeft--, true) : false))
    if (kept.length < images.length) content = `${content ? `${content}\n\n` : ''}[${images.length - kept.length} earlier image(s) not resent to save space]`
    if (user && !content && !kept.length) content = '[an attached image is no longer available]' // keeps the turn order intact
    if (!content && !kept.length) continue
    out.push({ role: user ? 'user' : 'assistant', content: content || '', ...(kept.length ? { images: kept } : {}) })
  }
  return out.reverse()
}
