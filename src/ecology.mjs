// Server-only resource transitions. A clear observation records a signed signal,
// not a success claim from a browser. A second observer can compare a fresh exposure.
const costs = {
  sleep: 0,
  eat: 0,
  share: 0,
  collect: 1,
  refill: 1,
  repair: 1,
  align: 1,
  scan: 2,
  verify: 2,
}
export function skyCell(c, a) {
  return /^sky-(heat|rain|mild)-[01]-[01]-[01]$/.test(c) && Object.hasOwn(costs, a)
}
export function createEco() {
  return {
    schema: 1,
    enabled: true,
    people: {},
    water: 6,
    tool: 6,
    ripe: 0,
    focus: 0,
    turns: 0,
    cursor: 0,
    ordinary: false,
    frame: null,
    feed: [],
    totals: {
      filled: 0,
      used: 0,
      repaired: 0,
      worn: 0,
      grown: 0,
      picked: 0,
      eaten: 0,
      shared: 0,
      exposures: 0,
      clear: 0,
      matched: 0,
      disputed: 0,
      spent: 0,
      restored: 0,
    },
  }
}
export function person(e, id) {
  return (e.people[id] ??= { energy: 10, berries: 0 })
}
export function energy(e, id, delta) {
  const p = person(e, id)
  const change = Math.min(10 - p.energy, Math.max(-p.energy, delta))
  p.energy += change
  if (change > 0) e.totals.restored += change
  else e.totals.spent -= change
  return change
}
function allowed(e, job) {
  return !job || (e.tool > 0 && (job !== 'water' || e.water > 0))
}
function use(e, water = 0) {
  e.tool--
  e.totals.worn++
  e.water -= water
  e.totals.used += water
}
export function labor(e, id, job, cost, waiting) {
  if (cost > person(e, id).energy || !allowed(e, job)) throw Error('unavailable labor')
  if (job) use(e, Number(job === 'water'))
  return energy(e, id, waiting ? 2 : -cost)
}
export function grow(e) {
  const gain = Math.min(2, 8 - e.ripe)
  e.ripe += gain
  e.totals.grown += gain
  return gain
}
export function publicEco(e, ids) {
  const { water, tool, ripe, focus, turns, frame } = e
  return {
    water,
    tool,
    ripe,
    focus,
    turns,
    night: nightAt(turns),
    clear: e.totals.clear,
    matched: e.totals.matched,
    disputed: e.totals.disputed,
    pending: frame?.owner ?? null,
    people: ids.map((id) => ({
      id,
      energy: e.people[id]?.energy ?? 10,
      berries: e.people[id]?.berries ?? 0,
    })),
    feed: e.feed.map(({ id, action, peer, outcome, reading, night, turn }) => ({
      id,
      action,
      peer,
      outcome,
      reading,
      night,
      turn,
    })),
  }
}
export const nightAt = (t) => t % 8 >= 4
export function options(e, id, peers) {
  const p = person(e, id),
    list = ['sleep']
  if (p.berries && p.energy < 10) list.push('eat')
  if (p.berries && peers.length) list.push('share')
  if (p.energy >= 1) {
    if (e.ripe && p.berries < 3) list.push('collect')
    if (e.water < 6) list.push('refill')
    if (e.tool < 6) list.push('repair')
    if (e.tool && e.water && e.focus < 3) list.push('align')
  }
  if (p.energy >= 2 && e.tool) {
    list.push('scan')
    if (e.frame && e.frame.owner !== id) list.push('verify')
  }
  return list
}
export function perform(e, id, action, peer, weather, random, root) {
  const peers =
    peer && id !== peer && Object.hasOwn(e.people, peer) && e.people[peer].berries < 3 ? [peer] : []
  if (!options(e, id, peers).includes(action)) throw Error('unavailable workshop action')
  const t = e.totals,
    p = person(e, id),
    night = nightAt(e.turns)
  const cost = costs[action]
  let gain = 0,
    outcome = action,
    reading = null,
    reference = null
  energy(e, id, -cost)
  if (action === 'sleep') gain = energy(e, id, 4) / 10
  if (action === 'eat') {
    p.berries--
    t.eaten++
    gain = energy(e, id, 7) / 8
  }
  if (action === 'share') {
    p.berries--
    person(e, peer).berries++
    t.shared++
    gain = 0
  }
  if (action === 'collect') {
    e.ripe--
    p.berries++
    t.picked++
    gain = 0.55
  }
  if (action === 'repair' || action === 'refill') {
    const repair = action === 'repair',
      k = repair ? 'tool' : 'water'
    const amount = Math.min(6 - e[k], repair ? 4 : 3)
    t[repair ? 'repaired' : 'filled'] += amount
    e[k] += amount
    gain = amount * 0.15
  }
  if (action === 'align') {
    use(e, 1)
    gain = (3 - e.focus) * 0.18
    e.focus = 3
  }
  if (action === 'scan' || action === 'verify') {
    use(e)
    t.exposures++
    const prior = e.frame
    // Photometry of the same synthetic source. Focus wears on every exposure.
    const clarity =
      (night ? 0.52 : 0.04) +
      (weather === 'rain' ? -0.24 : weather === 'heat' ? 0.1 : 0) +
      e.focus * 0.11
    e.focus = Math.max(0, e.focus - 1)
    outcome = 'blur'
    if (action === 'verify') {
      reference = prior.root
      peer = prior.owner
    }
    if (random[0] < clarity) {
      reading = random[1] < 0.88 ? 1 : -1
      t.clear++
      gain = 1
      if (action === 'verify') {
        outcome = prior.reading === reading ? 'matched' : 'disputed'
        t[outcome]++
        e.frame = null
      } else {
        outcome = 'recorded'
        e.frame = { owner: id, reading, root }
      }
    }
  }
  e.turns++
  const row = { id, action, peer, outcome, reading, night, turn: e.turns }
  e.feed = [...e.feed, row].slice(-6)
  return { ...row, reference, cost, reward: Math.round((gain - 0.18 * cost) * 100) / 100 }
}
