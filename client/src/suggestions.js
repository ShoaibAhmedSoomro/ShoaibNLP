// Starter prompts for an empty chat. `icon` names an entry in Icons.jsx; `tools: true` needs the agent tools.
// Short answers on purpose: replies are capped by MAX_TOKENS on the server.
export const SUGGESTIONS = [
  { icon: 'grammar', text: 'Fix the grammar: “their going to the office tomorrow”' },
  { icon: 'regex', text: 'Write a regex that matches an email address' },
  { icon: 'temperature', text: 'Convert 72°F to Celsius' },
  { icon: 'book', text: 'Summarise Hamlet in two sentences' },
  { icon: 'translate', text: 'Translate “Where is the train station?” into Urdu and Arabic' },
  { icon: 'mail', text: 'Write a two-line reply declining a meeting politely' },
  { icon: 'code', text: 'Explain what `Array.prototype.reduce` does with one example' },
  { icon: 'idea', text: 'Give me three names for a cosy coffee shop' },
  { icon: 'clock', text: 'What time is it in Tokyo and New York right now?', tools: true },
  { icon: 'calculator', text: 'What is 18% of 2,450, then divided by 7?', tools: true },
  { icon: 'landmark', text: 'Look up Mohenjo-daro on Wikipedia and give me three facts', tools: true },
  { icon: 'globe', text: 'Read https://example.com and tell me what the page says', tools: true },
]

// A random pick of `count` suggestions, mixing in tool prompts when tools are on.
export function pickSuggestions(toolsOn, count = 4, random = Math.random) {
  const pool = SUGGESTIONS.filter((s) => toolsOn || !s.tools)
  const shuffled = pool.map((s) => [random(), s]).sort((a, b) => a[0] - b[0]).map(([, s]) => s)
  return shuffled.slice(0, count)
}
