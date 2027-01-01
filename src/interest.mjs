// Offline protocol only. A notebook records observations; a separate rolling
// table suffices for decisions. A literal notebook swap never silently retrains.
import { createEco, labor, person } from './ecology.mjs'

export function digest(history) {
  const memory = [[], []]
  for (const [z, cue, mark, reward] of history) remember(memory, z, cue, mark, reward)
  return memory
}
function remember(memory, z, cue, mark, reward) {
  const rows = memory[z]
  const novel = !rows.some(([x, y]) => cue === x && mark === y)
  rows.push([cue, mark, reward])
  if (rows.length > 12) rows.shift()
  return Number(novel)
}
export function stats(rows) {
  const mean = (xs, i) => (1 + xs.reduce((n, x) => n + x[i], 0)) / (2 + xs.length)
  const estimates = [0, 1].map((cue) =>
    mean(
      rows.filter((r) => r[0] === cue),
      1,
    ),
  )
  return { estimates, paid: mean(rows, 2), link: Math.abs(estimates[0] - estimates[1]) }
}
export function start(book, memory = digest(book)) {
  return { book: structuredClone(book), memory: structuredClone(memory), eco: createEco(), goal: null }
}
export function view(s, { cues, blocked, flash }) {
  return {
    energy: person(s.eco, 'solo').energy,
    goal: s.goal && { ...s.goal },
    cues: [...cues],
    blocked,
    flash,
    summaries: s.memory.map(stats),
  }
}

// No outcomes, future weather, world identity or seed here. The policy picks a
// question to investigate. Its prediction need not have the same polarity
// as the motivation to investigate it.
export function propose(v, mode, anchor, draw, tie) {
  const [a, b] = v.summaries
  const prob =
    mode === 'A'
      ? 1 - anchor
      : mode === 'B'
        ? 0.5
        : 1 / (1 + Math.exp(4 * (mode === 'C' ? b.paid - a.paid : b.link - a.link)))
  const z = v.blocked === null ? Number(draw >= prob) : 1 - v.blocked
  const cue = v.cues[z]
  const p = v.summaries[z].estimates[cue]
  return { z, cue, guess: Number(p === 0.5 ? tie < 0.5 : p > 0.5), wait: 0, redo: false }
}
export function choose(v, mode, anchor, r) {
  const g = v.goal
  if (!v.energy) return 'rest'
  if (v.flash !== null && v.flash !== v.blocked && r[0] < (g ? 0.4 : 0.65)) return 'catch'
  if (g) {
    if (g.z === v.blocked) return 'pause'
    if (r[1] < 0.06) return 'drop'
    if (v.energy < 3 && r[2] < 0.45) return 'rest'
    return g.redo ? 'redo' : 'read'
  }
  if (r[2] < (v.energy < 3 ? 0.65 : 0.18)) return r[3] < 0.75 ? 'rest' : 'roam'
  return propose(v, mode, anchor, r[4], r[5])
}

// Only settlement gets to see marks and payment. The cue on a prepared
// specimen stays fixed, its reading is drawn at inspection time.
export function step(s, world, mode, anchor, r) {
  const v = view(s, world)
  const choice = choose(v, mode, anchor, r)
  const act = typeof choice === 'string' ? choice : 'prep'
  const g = s.goal
  const z = act === 'prep' ? choice.z : act === 'catch' ? v.flash : (g?.z ?? null)
  const cost = Number(['prep', 'catch', 'redo', 'read'].includes(act))
  if (cost && (z === null || z === v.blocked)) throw Error('blocked')
  labor(s.eco, 'solo', null, cost, act === 'rest')
  let end = act,
    resumed = 0,
    mark = null,
    pay = null,
    novel = null
  if (act === 'prep') s.goal = choice
  if (act === 'catch' && g) g.redo = true
  if (act === 'drop') s.goal = null
  if (act === 'read' || act === 'redo') {
    resumed = Number(g.wait > 0)
    g.wait = 0
    if (act === 'redo') g.redo = false
    else {
      mark = world.marks[z][g.cue]
      pay = world.pay[z]
      novel = remember(s.memory, z, g.cue, mark, pay)
      s.book.push([z, g.cue, mark, pay])
      s.goal = null
    }
  } else if (g && s.goal && ++g.wait > 3) {
    end = 'timeout'
    s.goal = null
  }
  const q = act === 'prep' ? choice : v.goal
  return [
    act,
    z,
    q?.z ?? null,
    q?.cue ?? null,
    q?.guess ?? null,
    mark,
    pay,
    novel,
    person(s.eco, 'solo').energy,
    resumed,
    Number(end === 'timeout'),
  ]
}
