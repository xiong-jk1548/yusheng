import { createHash } from 'node:crypto'
import { random } from './scenario.mjs'
import { createEco, labor, person } from './ecology.mjs'
import { digest, start, step } from './interest.mjs'

export const modes = ['A', 'B', 'C', 'D']
export const forks = ['same', 'raw', 'rebuild', 'replace', 'state', 'quiet', 'reverse']
export const seeds = Array.from({ length: 24 }, (_, i) => 70101 + i)
function stream(seed, name) {
  return random(
    createHash('sha256')
      .update(seed + '/' + name)
      .digest()
      .readUInt32LE(),
  )
}
function shuffle(xs, rand) {
  for (let k = xs.length - 1; k > 0; k--) {
    const j = Math.floor(rand() * (k + 1))
    ;[xs[k], xs[j]] = [xs[j], xs[k]]
  }
  return xs
}
export function experience(seed, side) {
  const rand = stream(seed, 'intake')
  const eco = createEco(),
    book = []
  for (let block = 0; block < 3; block++) {
    const pairs = shuffle(
      [
        [0, 0],
        [0, 1],
        [1, 0],
        [1, 1],
      ],
      rand,
    )
    const pay = shuffle([1, 1, 0, 0], rand)
    for (const [mark, other] of pairs) {
      const reward = pay.pop()
      for (const z of [0, 1]) {
        const cue = block < 2 && z === side ? mark ^ seed % 2 : other
        labor(eco, 'solo', null, 1, false)
        labor(eco, 'solo', null, 1, false)
        book.push([z, cue, mark, reward])
        labor(eco, 'solo', null, 0, true)
      }
    }
  }
  if (person(eco, 'solo').energy !== 10 || eco.totals.spent !== 48) throw Error('intake energy')
  return book
}
export function schedule(seed, phase) {
  const rng = stream(seed, phase + '/world'),
    policy = stream(seed, phase + '/choices')
  const bit = () => Number(rng() < 0.5)
  return Array.from({ length: 32 }, (_, t) => ({
    cues: [bit(), bit()],
    marks: [0, 1].map(() => [0, 1].map((cue) => cue ^ seed % 2 ^ Number(rng() < 0.1))),
    pay: [bit(), bit()],
    flash: t % 4 === 2 ? bit() : null,
    blocked: phase === 'transfer' && t >= 8 && t < 16 ? 0 : null,
    r: Array.from({ length: 6 }, policy),
  }))
}
export function intervene(own, other, fork) {
  const book = ['raw', 'replace'].includes(fork)
    ? other.book.slice(0, 24).concat(own.book.slice(24))
    : own.book
  const memory =
    fork === 'state' ? other.memory : ['rebuild', 'replace'].includes(fork) ? digest(book) : own.memory
  return start(book, memory)
}
export function run(s, frames, mode, anchor, fork) {
  return frames.map(({ r, ...original }) => {
    const world = { ...original }
    if (fork === 'quiet') world.flash = null
    if (fork === 'reverse') world.marks = world.marks.map((row) => row.map((x) => 1 - x))
    const row = step(s, world, mode, anchor, r)
    if (row[8] !== 10 + s.eco.totals.restored - s.eco.totals.spent) throw Error('energy')
    return row
  })
}
export function pair(seed) {
  const intake = [experience(seed, 0), experience(seed, 1)]
  const anchor = (seed >> 1) % 2
  const free = schedule(seed, 'free'),
    transfer = schedule(seed, 'transfer')
  const traces = {}
  for (const mode of modes) {
    const agents = intake.map((book) => start(book))
    const histories = agents.map((a) => run(a, free, mode, anchor))
    traces[mode] = agents.map((a, i) => {
      const record = { free: histories[i] }
      for (const k of forks) record[k] = run(intervene(a, agents[1 - i], k), transfer, mode, anchor, k)
      return record
    })
  }
  return { seed, anchor, intake, free, transfer, traces }
}
