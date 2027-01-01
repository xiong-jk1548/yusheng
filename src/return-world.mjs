import { createHash } from 'node:crypto'
import { random } from './scenario.mjs'
import { labor, person, createEco } from './ecology.mjs'
import { design } from './question-world.mjs'
import { calibrate } from './question.mjs'
import { draft, choose, revise } from './return.mjs'

export const rules = ['R', 'L', 'B', 'P']
export const treatments = ['original', 'exchange', 'deleted', 'resolved']
function stream(seed, key) {
  return random(
    createHash('sha256')
      .update('return/' + seed + '/' + key)
      .digest()
      .readUInt32LE(),
  )
}
function photoPair(seed, t, trial) {
  const rand = stream(seed, 'context' + t),
    draw = stream(seed, 'authors' + t)()
  const accuracy = ((t >> 1) ^ seed) & 1 ? 7 / 8 : 5 / 8
  const photos = trial.signals
    .map((s) => {
      const { filter, light } = s.question
      const mark = s.answer ^ light ^ Number(rand() >= accuracy)
      return { filter, light, mark, accuracy }
    })
    .sort((a, b) => a.filter - b.filter)
  const order = (t ^ (t >> 1) ^ (t >> 2) ^ seed) & 1
  const shelf = [order, 1 - order].map((i) => ({
    kind: 'shelf',
    filter: trial.signals[i].question.filter,
  }))
  // Antithetic tie-break, including a possible draw of exactly zero.
  const draws = [draw, (draw + 0.5) % 1]
  return {
    photos,
    shelf,
    draws,
    authors: draws.map((x) => draft(photos, x)),
    task: ((t >> 2) ^ (seed >> 1)) & 1 ? 0.06 : 0,
  }
}
export function history(frame, who, treatment, assay) {
  const events = frame.photos.map((p) => ({ kind: 'photo', ...p }))
  if (treatment !== 'deleted')
    events.push({ ...frame.authors[treatment === 'exchange' ? 1 - who : who] })
  if (treatment === 'resolved') events.push({ kind: 'assay', ref: 1, bit: assay })
  return events.concat(structuredClone(frame.shelf))
}
export function scene(model, events, trial, mirror, task, energy) {
  const offers = [0, 1].map((z) => ({ ...trial.signals[z ^ mirror].option }))
  return structuredClone({ model, events, offers, task, energy })
}
function turn(rule, input, trial, mirror, eco) {
  const { action, values } = choose(rule, input)
  const flipped = structuredClone(input)
  for (const x of flipped.events)
    if (x.kind === 'prediction') {
      x.p = 1 - x.p
      x.answer ^= 1
    }
  const inverted = choose(rule, flipped).action
  const scan = typeof action === 'number'
  const cost = scan ? 2 : Number(action === 'sort')
  labor(eco, 'solo', null, cost, action === 'rest')
  const reading = scan ? { ...input.offers[action], mark: trial.signals[action ^ mirror].mark } : null
  return {
    action,
    values,
    inverted,
    reading,
    after: revise(input.model, input.events, reading),
    cost,
    energy: person(eco, 'solo').energy,
  }
}
export function simulate(seed) {
  const { rows, lab, trials } = design(seed)
  const model = calibrate(rows)
  const frames = trials.map((t, i) => photoPair(seed, i, t))
  const runs = []
  for (const rule of rules)
    for (const treatment of treatments)
      for (const who of [0, 1])
        for (const mirror of [0, 1]) {
          const eco = createEco()
          for (const _ of rows) {
            labor(eco, 'solo', null, 2, false)
            labor(eco, 'solo', null, 0, true)
          }
          let refill = 0
          const ledger = trials.map((trial, i) => {
            const frame = frames[i]
            // Each scene begins with a fresh battery; don't count a reset as rest.
            const actor = person(eco, 'solo')
            refill += 10 - actor.energy
            actor.energy = 10
            labor(eco, 'solo', null, 2, false)
            const events = history(
              frame,
              who,
              treatment,
              treatment === 'resolved'
                ? trial.signals.find((s) => s.question.filter === frame.authors[who].filter).answer
                : undefined,
            )
            const input = scene(model, events, trial, mirror, frame.task, actor.energy)
            return turn(rule, input, trial, mirror, eco)
          })
          runs.push({
            rule,
            treatment,
            who,
            mirror,
            ledger,
            steps: 4 * ledger.length,
            spent: eco.totals.spent,
            restored: eco.totals.restored,
            refill,
          })
        }
  return { seed, rows, lab, trials, frames, runs }
}
