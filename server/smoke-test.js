// Smoke test against a running server: `npm start` in one terminal, `npm test` in another.
import assert from 'node:assert/strict'

const url = process.env.SERVER_URL || `http://localhost:${process.env.PORT || 3080}`

const health = await fetch(url)
assert.equal(health.status, 200)

const bad = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
assert.equal(bad.status, 400)
assert.ok((await bad.json()).error)

console.log('smoke test passed')
