// Which provider and model new messages go to. Pure helpers plus localStorage persistence.
const KEY = 'shoaibnlp.model.v1'

export const loadSelection = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY))
    return s && typeof s.provider === 'string' && typeof s.model === 'string' ? s : null
  } catch {
    return null
  }
}

export const saveSelection = (s) => {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s))
  } catch (e) {
    console.warn('Could not save the model choice', e)
  }
}

// Keep the saved choice while it is still available; otherwise fall back to the first ready provider.
export const resolveSelection = (providers, saved) => {
  if (!providers) return saved
  const ready = providers.filter((p) => p.configured)
  const savedProvider = ready.find((p) => p.id === saved?.provider)
  if (savedProvider && (savedProvider.models.some((m) => m.id === saved.model) || (savedProvider.error && saved.model))) return saved
  const first = savedProvider?.models.length ? savedProvider : ready.find((p) => p.models.length)
  if (!first) return null
  const model = first.models.find((m) => m.id === 'gpt-4o-mini') ?? first.models[0]
  return { provider: first.id, model: model.id }
}

export const modelName = (providers, provider, model) =>
  providers?.find((p) => p.id === provider)?.models.find((m) => m.id === model)?.name ?? model
