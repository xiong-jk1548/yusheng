// Post hoc read-only checks. Do not import the simulator or generate more worlds.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const load = (name) =>
  JSON.parse(readFileSync(new URL('./results/interest-' + name + '.json', import.meta.url)))
const worlds = load('raw'),
  report = load('score')
assert.deepEqual(
  worlds.map((w) => w.seed),
  report.seeds,
)
assert.equal(worlds.length, 24)
const n = (rows, act, z) => rows.filter((r) => r[0] === act && (z === undefined || r[1] === z)).length
const samePlan = (x, y) =>
  assert.deepEqual(
    x.map((r) => r.slice(0, 4)),
    y.map((r) => r.slice(0, 4)),
  )
let prefix = 0,
  records = 0,
  min = 24,
  pending = 0,
  newSky = 0,
  newRead = 0,
  stalled = 0
const polarity = [
  { old: 0, new: 0 },
  { old: 0, new: 0 },
]
for (const [i, w] of worlds.entries()) {
  for (const [mode, lives] of Object.entries(w.traces)) {
    for (const [fork, start, end, k] of [
      ['free', 16, 32, 'freeLate'],
      ['same', 0, 8, 'sameStart'],
      ['replace', 0, 8, 'replaceStart'],
      ['state', 0, 8, 'stateStart'],
    ]) {
      const [a, b] = lives.map((l) => {
        const rows = l[fork].slice(start, end)
        return n(rows, 'read', 0) - n(rows, 'read', 1)
      })
      assert.equal((a - b) / (2 * (end - start)), report.groups[mode][k].h.values[i])
    }
    for (const life of lives) {
      assert.deepEqual(life.raw, life.same)
      assert.deepEqual(life.rebuild, life.same)
      if (mode !== 'D') samePlan(life.same, life.replace)
    }
  }
  const lives = w.traces.D
  for (const [side, l] of lives.entries()) {
    // A whole learned-state transplant should clone the partner's exact behavior.
    assert.deepEqual(l.state, lives[1 - side].same)
    const remaining = [0, 1].map((z) => Math.max(0, 12 - n(l.free, 'read', z)))
    prefix += remaining.reduce((a, b) => a + Math.max(0, b - 4), 0)
    records += remaining[0] + remaining[1]
    min = Math.min(min, remaining[0] + remaining[1])
    if (l.same[8][2] === 0) {
      pending++
      assert.ok(l.same.slice(8, 16).some((r) => r[10]))
      const tail = l.same.slice(16)
      if (n(tail, 'prep', 0)) newSky++
      if (n(tail, 'read', 0)) newRead++
      if (!n(tail, 'prep')) stalled++
    }
    l.reverse.forEach(([act, , , cue, guess], t) => {
      if (act === 'read') polarity[Number(t >= 16)][guess === (cue ^ w.seed % 2) ? 'old' : 'new']++
    })
  }
}
console.log({
  records,
  slots: worlds.length * 2 * 24,
  min,
  prefix,
  pending,
  newSky,
  newRead,
  stalled,
  polarity,
})
