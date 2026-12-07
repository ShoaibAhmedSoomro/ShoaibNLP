import { useEffect, useState } from 'react'
import { MonitorIcon, MoonIcon, SunIcon } from './Icons'

// System / Light / Dark. index.html applies the saved choice before first paint; this keeps it in sync.
const KEY = 'shoaibnlp.theme'
const OPTIONS = [
  { value: 'system', label: 'System', Icon: MonitorIcon },
  { value: 'light', label: 'Light', Icon: SunIcon },
  { value: 'dark', label: 'Dark', Icon: MoonIcon },
]

const read = () => {
  try {
    return localStorage.getItem(KEY) || 'system'
  } catch {
    return 'system'
  }
}

const ThemeSwitch = () => {
  const [theme, setTheme] = useState(read)

  useEffect(() => {
    const root = document.documentElement
    if (theme === 'system') delete root.dataset.theme
    else root.dataset.theme = theme
    try {
      localStorage.setItem(KEY, theme)
    } catch (e) {
      console.warn('Could not save the theme', e)
    }
  }, [theme])

  return (
    <div className="theme-switch" role="radiogroup" aria-label="Theme">
      {OPTIONS.map(({ value, label, Icon }) => (
        <button key={value} type="button" role="radio" aria-checked={theme === value} aria-label={label} title={label}
          className="theme-option" onClick={() => setTheme(value)}>
          <Icon />
        </button>
      ))}
    </div>
  )
}

export default ThemeSwitch
