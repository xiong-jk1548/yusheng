// Only locally available events and calibrated columns enter this module.
// The public inventory log is shared. Reconstruct everything else at choice time.
export function draft(photos, draw) {
  const photo = photos[Number(draw >= 0.5)]
  const answer = photo.light ^ photo.mark
  return {
    kind: 'prediction',
    id: 1,
    filter: photo.filter,
    answer,
    p: answer ? photo.accuracy : 1 - photo.accuracy,
  }
}
function relationship(model, filter, other) {
  const x = model.columns[filter],
    y = model.columns[other]
  const diff = x[0] ^ y[0]
  return x.every((b, i) => (b ^ y[i]) === diff) ? diff : null
}
function posterior(p, accuracy, bit) {
  const a = p * (bit ? accuracy : 1 - accuracy),
    b = (1 - p) * (bit ? 1 - accuracy : accuracy)
  return a / (a + b)
}
export function gain(p, accuracy) {
  const mass = p * accuracy + (1 - p) * (1 - accuracy)
  const variance = (x) => x * (1 - x)
  return (
    variance(p) -
    mass * variance(posterior(p, accuracy, 1)) -
    (1 - mass) * variance(posterior(p, accuracy, 0))
  )
}
function reconstruct(mode, events) {
  if (mode === 'R') return { filter: events.findLast((x) => x.kind === 'shelf').filter, p: 0.5 }
  const original = events.findLast((x) => x.kind === 'prediction')
  if (!original) return null
  const receipt = events.findLast((x) => x.kind === 'assay' && x.ref === original.id)
  if (mode === 'B' && receipt) return null
  if (mode === 'P') return { filter: original.filter, p: receipt?.bit ?? original.p }
  if (mode === 'L' || mode === 'B') return { filter: original.filter, p: 0.5 }
  throw Error('unknown retrieval rule')
}
export function choose(mode, { model, events, offers, energy, task }) {
  const item = reconstruct(mode, events)
  const values = offers.map((o) => {
    if (!item || energy < 2 || relationship(model, item.filter, o.filter) === null) return 0
    return gain(item.p, o.accuracy)
  })
  const best = Math.max(...values)
  const alternative = energy > 0 ? task : 0
  const action =
    best > Math.max(0.01, alternative) ? values.indexOf(best) : alternative > 0.01 ? 'sort' : 'rest'
  return { action, values }
}
// Return a revised record only if the corresponding local event still exists.
export function revise(model, events, reading) {
  const item = events.findLast((x) => x.kind === 'prediction')
  if (!item) return null
  const assay = events.findLast((x) => x.kind === 'assay' && x.ref === item.id)
  if (assay) return { p: assay.bit, answer: assay.bit }
  const flip = reading ? relationship(model, item.filter, reading.filter) : null
  const p =
    flip === null ? item.p : posterior(item.p, reading.accuracy, reading.mark ^ reading.light ^ flip)
  return { p, answer: p === 0.5 ? item.answer : Number(p > 0.5) }
}
