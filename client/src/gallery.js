// Generated media, kept in this browser's IndexedDB (files are too big for localStorage).
// Item: { id, kind, provider, model, prompt, options, status: 'running'|'done'|'failed', job?, detail?, error?,
//         assets: [{ type, mime?, blob?, url?, expires? }], createdAt }
const DB = 'shoaibnlp-media'
const STORE = 'items'

let dbPromise
const open = () =>
  (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))

const tx = async (mode, fn) => {
  const db = await open()
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const result = fn(t.objectStore(STORE))
    t.oncomplete = () => resolve(result?.result ?? result)
    t.onerror = () => reject(t.error)
  })
}

export const listItems = async () => {
  try {
    const all = await tx('readonly', (s) => s.getAll())
    return all.sort((a, b) => b.createdAt - a.createdAt)
  } catch {
    return [] // private mode or storage blocked: the studio still works, it just won't remember
  }
}
export const putItem = (item) => tx('readwrite', (s) => s.put(item)).catch((e) => console.warn('Could not save media', e))
export const deleteItem = (id) => tx('readwrite', (s) => s.delete(id)).catch((e) => console.warn('Could not delete media', e))

export const newItem = ({ kind, provider, model, prompt, options }) => ({
  id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
  kind, provider, model, prompt, options, status: 'running', assets: [], createdAt: Date.now(),
})

// base64 -> Blob
export const blobFromBase64 = (data, mime) => {
  const bin = atob(data)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

export const extFor = (asset) => {
  const mime = asset.mime || asset.blob?.type || ''
  return { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'model/gltf-binary': 'glb' }[mime]
    || (asset.type === '3d' ? 'glb' : asset.type === 'video' ? 'mp4' : asset.type === 'audio' ? 'mp3' : 'png')
}
