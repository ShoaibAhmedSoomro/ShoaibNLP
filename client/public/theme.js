// Apply the saved theme before first paint (System / Light / Dark switch in the sidebar). A file, not inline, so the CSP allows it.
try {
  const t = localStorage.getItem('shoaibnlp.theme')
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t
} catch {}
