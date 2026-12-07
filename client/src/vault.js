// The visitor's own API keys. They live only in this browser and go to the server with each request,
// which uses them for that request and keeps nothing. "Remember" picks localStorage; otherwise the tab's sessionStorage.
// shortcut: keys are stored as plain text in browser storage, protected only by this site's origin and its CSP;
// a passphrase-encrypted vault (Web Crypto) is the upgrade if visitors share devices.
const KEY = 'shoaibnlp.vault.v1'
const empty = () => ({ remember: true, providers: {}, custom: [], tools: {}, media: {} })

export function loadVault() {
  for (const store of [localStorage, sessionStorage]) {
    try {
      const v = JSON.parse(store.getItem(KEY))
      if (v && typeof v === 'object') return { ...empty(), ...v }
    } catch {
      // unavailable or corrupt: try the next store, then start empty
    }
  }
  return empty()
}

export function saveVault(vault) {
  try {
    const [keep, drop] = vault.remember ? [localStorage, sessionStorage] : [sessionStorage, localStorage]
    keep.setItem(KEY, JSON.stringify(vault))
    drop.removeItem(KEY)
  } catch (e) {
    console.warn('Could not save keys', e)
  }
}

export const mask = (key) => (key ? `••••${key.slice(-4)}` : '')

// Custom endpoints appear in the picker as "custom:<id>"; the server sees provider "custom" plus the base URL.
export const customId = (c) => `custom:${c.id}`

// The provider fields a chat or model request needs for a picker id.
export function requestFor(vault, pickerId) {
  if (pickerId?.startsWith('custom:')) {
    const c = vault.custom.find((x) => customId(x) === pickerId)
    return c ? { provider: 'custom', baseUrl: c.baseUrl, apiKey: c.key || undefined } : { provider: 'custom' }
  }
  return { provider: pickerId, apiKey: vault.providers[pickerId]?.key || undefined }
}
