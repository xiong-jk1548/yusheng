import { creekTurn, creekScene, consume } from '../../src/creek.mjs'
import {
  person,
  labor,
  grow,
  skyCell,
  options,
  publicEco,
  perform,
  nightAt,
} from '../../src/ecology.mjs'
// Remote shared planter. No operator verbs, wall clock catch-up, or model calls.
// Only the trusted world scheduler calls takeGardenTurn, inside its transaction.
const jobs = ['water', 'drain', 'tend']
const prices = { water: 3, drain: 2, tend: 2, help: 1, ask: 1, wait: 0, decline: 0 }
const round = (x) => Math.round(x * 10000) / 10000
const bound = (n) => Math.max(0, Math.min(4, n))
const jobOf = (action) => (action.startsWith('ask-') ? action.slice(4) : action)
// Optional online predictor, private per resident and per arm. Never read latent weather.
const arms = [...jobs, ...jobs.map((j) => 'ask-' + j), 'help', 'decline', 'wait']
const dimensions = [5, 2, 4, 4]
const width = (mode) => (mode === 'pairs' ? 98 : 16)
const enabledMode = (mode) => mode === 'pairs' || mode === 'linear'
function active(context, mode) {
  const [, m, t, p, o] = context.split('-')
  const u = [+m, +t, ['heat', 'rain', 'mild', 'late'].indexOf(p), [...jobs, 'free'].indexOf(o)]
  const indices = [0]
  let base = 1
  for (const [i, d] of dimensions.entries()) {
    indices.push(base + u[i])
    base += d
  }
  if (mode === 'pairs')
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < i; j++) {
        indices.push(base + u[i] * dimensions[j] + u[j])
        base += dimensions[i] * dimensions[j]
      }
  return indices
}
function valid(model, mode) {
  if (
    model?.v !== 1 ||
    model.mode !== mode ||
    !Array.isArray(model.rows) ||
    model.rows.length !== arms.length
  )
    return false
  for (const row of model.rows) {
    if (
      !Number.isSafeInteger(row?.n) ||
      row.n < 0 ||
      row.n >= Number.MAX_SAFE_INTEGER ||
      !Array.isArray(row.w) ||
      row.w.length !== width(mode)
    )
      return false
    for (const z of row.w) if (!Number.isFinite(z) || Math.abs(z) > 2) return false
  }
  return true
}
const probability = (row, indices) => 1 / (1 + Math.exp(-indices.reduce((s, j) => s + row.w[j], 0)))
function train(garden, mode, context, action, bloom, factor) {
  let bank = garden.predictors
  if (!bank || typeof bank !== 'object' || Array.isArray(bank)) bank = garden.predictors = {}
  const reset = bank[mode] !== undefined && !valid(bank[mode], mode)
  if (reset || !bank[mode])
    bank[mode] = { v: 1, mode, rows: arms.map(() => ({ n: 0, w: Array(width(mode)).fill(0) })) }
  const row = bank[mode].rows[arms.indexOf(action)]
  const indices = active(context, mode)
  const prior = probability(row, indices)
  for (const j of indices)
    row.w[j] = Math.max(-2, Math.min(2, row.w[j] + 0.04 * factor * (Number(bloom) - prior)))
  return { predictor: mode, reset, prior, samples: ++row.n }
}
export function gardenCell(context, action) {
  if (typeof context === 'string' && typeof action === 'string' && skyCell(context, action)) return true
  return (
    typeof context === 'string' &&
    /^pot-[0-4]-[01]-(heat|rain|mild|late)-(water|drain|tend|free)$/.test(context) &&
    (!context.endsWith('-free')
      ? ['help', 'decline', 'wait']
      : [...jobs, ...jobs.map((j) => 'ask-' + j), 'wait']
    ).includes(action)
  )
}
// Draws indexed by episode/slot. Policy choices never consume weather randomness.
function draw(g, stream) {
  let x = g.seed ^ Math.imul(g.cycle, 0x9e3779b9) ^ Math.imul(stream, 0x85ebca6b)
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}
function begin(g) {
  g.cycle++
  const rainier = Math.floor((g.cycle - 1) / 100) % 2
  const sky = draw(g, 1)
  g.weather = sky < (rainier ? 0.2 : 0.55) ? 'heat' : sky >= (rainier ? 0.45 : 0.8) ? 'rain' : 'mild'
  // Hidden actuator. On hot days a later cooling system adds water,
  // on rainy days its cover drains it. A missed weather impulse is possible.
  const polarity = g.change && rainier ? -1 : 1
  g.delta =
    g.weather === 'mild' || draw(g, 3) < 0.08
      ? 0
      : polarity * (g.weather === 'heat' ? -1 : g.weather === 'rain' ? 1 : 0)
  g.initial = Math.floor(draw(g, 2) * 5)
  g.moisture = g.initial
  g.tended = false
  g.steps = []
  g.request = null
}
export function createGarden({
  seed = 42,
  social = true,
  learn = true,
  single = false,
  change = true,
  fixed = false,
  predictor,
} = {}) {
  const g = {
    schema: 1,
    ...(enabledMode(predictor) ? { predictor } : {}),
    seed,
    social,
    learn,
    single,
    change,
    fixed,
    enabled: true,
    cycle: 0,
    cursor: 0,
    slot: true,
    last: null,
    feed: [],
    totals: {
      blooms: 0,
      spent: 0,
      asked: 0,
      helped: 0,
      declined: 0,
      expired: 0,
      positive: 0,
      harmful: 0,
    },
  }
  begin(g)
  return g
}
function applyJob(p, job) {
  if (job === 'water') p.moisture = bound(p.moisture + 1)
  if (job === 'drain') p.moisture = bound(p.moisture - 1)
  if (job === 'tend') p.tended = true
}
function drift(p, delta) {
  p.moisture = bound(p.moisture + delta)
}
const loss = (p) => Number(!p.tended) + Math.max(0, 2 - p.moisture, p.moisture - 3)
function without(g, skipped) {
  const p = { moisture: g.initial, tended: false }
  for (const [i, row] of g.steps.entries()) {
    if (row !== skipped) applyJob(p, row.job)
    if (i === 2) drift(p, g.delta)
  }
  return loss(p) === 0
}
const fresh = () => ({ cells: {}, general: {}, partners: {}, spent: 0, turns: 0, impact: 0 })
function partner(a, id) {
  return (a.garden.partners[id] ??= { sent: 0, completed: 0, helped: 0, useful: 0 })
}
const cellKey = (context, action) => context + '.' + action
// Back off to recent returns under the same instrument reading and action.
function value(a, c, m) {
  const cell = a.garden.cells[cellKey(c, m)]
  if (c.startsWith('sky-')) return cell?.value ?? 0
  const common = a.garden.general[cellKey(c.slice(0, 7), m)] ?? 0
  return cell ? 0.65 * cell.value + 0.35 * common : common
}
const guidance = (a, c, m) =>
  a.versions.findLast((v) => v.status === 'active' && v.context === c && v.action === m)
export function gardenPolicy(a) {
  if (!a.garden) return []
  return Object.entries(a.garden.cells).map(([k, v]) => {
    const [context, action] = k.split('.')
    return {
      context,
      action,
      ...v,
      estimate: round(value(a, context, action)),
      bias: guidance(a, context, action)?.bias ?? 0,
    }
  })
}
// No access to environment seed, hidden transition, success test or outcomes.
function select(obs, a, offer, peers, random) {
  const context = ['pot', obs.moisture, Number(obs.tended), obs.phase, offer?.job ?? 'free'].join('-')
  const available = jobs.filter((j) =>
    j === 'water' ? obs.moisture < 4 : j === 'drain' ? obs.moisture > 0 : !obs.tended,
  )
  const choices = offer
    ? ['help', 'decline', 'wait']
    : ['wait', ...available, ...(peers.length ? available.map((j) => 'ask-' + j) : [])]
  if (obs.eco) {
    for (let i = choices.length - 1; i >= 0; i--) {
      const m = choices[i],
        job = m === 'help' ? offer.job : m
      if (
        prices[m.startsWith('ask-') ? 'ask' : m] > obs.energy ||
        (jobs.includes(job) && (!obs.tool || (job === 'water' && !obs.water)))
      )
        choices.splice(i, 1)
    }
  }
  const explore = !obs.fixed && random[0] < 0.22
  const mode = obs.predictor
  const model = a.garden.predictors?.[mode]
  const ready = enabledMode(mode) && valid(model, mode)
  const scores = choices.map((m) => {
    const p = offer && a.garden.partners[offer.from]
    // Partners are evaluated from verified joint outcomes, never free-form claims.
    const signal = m === 'help' && obs.trust && p ? (0.12 * p.useful) / (2 + p.helped) : 0
    let estimate = value(a, context, m)
    const row = ready && model.rows[arms.indexOf(m)]
    if (row?.n) {
      const cost = prices[m.startsWith('ask-') ? 'ask' : m]
      const p = obs.variant === 'constant' ? 0.5 : probability(row, active(context, mode))
      const net = p - 0.45 - (obs.variant === 'mask' ? 0 : 0.06 * cost)
      estimate = estimate * (1 - obs.mix) + obs.mix * net
    }
    return round(estimate + (guidance(a, context, m)?.bias ?? 0) + signal)
  })
  const pick = (options, n) => options[Math.floor(random[n] * options.length)]
  const chosen = obs.fixed
    ? choices[a.garden.turns % choices.length]
    : pick(
        choices.filter((m, i) => explore || scores[i] === Math.max(...scores)),
        1,
      )
  const action = obs.force ?? chosen
  if (!choices.includes(action)) throw Error('illegal intervention')
  let peer = offer?.from
  if (action.startsWith('ask-')) {
    const rates = peers.map((id) => {
      const r = a.garden.partners[id]
      return obs.trust && r ? (1 + r.completed) / (2 + r.sent) : 0.5
    })
    peer = pick(
      peers.filter((_, i) => explore || rates[i] === Math.max(...rates)),
      2,
    )
  }
  return {
    ...(enabledMode(mode) ? { predictor: mode, ready } : {}),
    context,
    action,
    peer,
    explore,
    choices,
    scores,
    version: guidance(a, context, action)?.id,
  }
}
function publish(g, row) {
  g.feed.push(row)
  g.feed = g.feed.slice(-10)
}
function harvest(g, s, now, event, push, config) {
  const bloom = loss(g) === 0
  const spent = g.steps.reduce((n, r) => n + r.cost, 0)
  const impacts = []
  for (const row of g.steps) {
    const { id, action, context, cost, version, root } = row
    const i = g.steps.indexOf(row)
    const label =
      config.variant === 'noise' ? config.noise[i] : config.variant === 'invert' ? !bloom : bloom
    const factor =
      config.variant === 'late' ? 0.5 + 0.2 * i : config.variant === 'early' ? 1.5 - 0.2 * i : 1
    const a = s.agents[id]
    const paired = action.startsWith('ask-')
      ? g.steps.find((r) => r.reply === root && r.action === 'help')
      : null
    const work = paired ?? row
    // Leave one executed job out, holding later choices and weather fixed.
    // Split one joint job equally. Marginal effects need not sum to the harvest.
    const share = paired || action === 'help' ? 0.5 : 1
    const impact = share * (Number(bloom) - Number(without(g, work)))
    const reward = round(Number(bloom) - 0.45 - cost * 0.06)
    const key = cellKey(context, action)
    const cell = (a.garden.cells[key] ??= { n: 0, value: 0 })
    const before = cell.value
    cell.n++
    if (g.learn) {
      const broad = cellKey(context.slice(0, 7), action)
      const previous = a.garden.general[broad] ?? 0
      a.garden.general[broad] = round(previous + 0.16 * (reward - previous))
      cell.value = round(before + 0.28 * (reward - before))
    }
    a.garden.impact += impact
    if (paired) partner(a, row.peer).completed++
    if (action === 'help') {
      const r = partner(a, row.peer)
      r.helped++
      r.useful += bloom ? 1 : -1
    }
    if (impact > 0) g.totals.positive += share
    if (impact < 0) g.totals.harmful += share
    const status = reward === 0 ? 'skipped' : reward > 0 ? 'success' : 'failure'
    event(s, id, 'feedback', bloom ? '绣球开花' : '本轮未开花', {
      source: 'garden',
      cycle: g.cycle,
      intent: root,
      context,
      action,
      status,
      reason: bloom ? 'bloom' : 'miss',
      cost,
      impact,
      reward,
      before,
      after: cell.value,
      ...(g.learn && enabledMode(g.predictor) && row.predictor === g.predictor
        ? train(a.garden, g.predictor, context, action, label, factor)
        : {}),
      version,
      reply: row.reply,
      job: work.job,
    })
    impacts.push({ id, action, impact, cost })
  }
  g.totals.blooms += Number(bloom)
  g.last = {
    ...(g.eco?.enabled ? { berries: bloom ? grow(g.eco) : 0 } : {}),
    cycle: g.cycle,
    weather: g.weather,
    moisture: g.moisture,
    tended: g.tended,
    bloom,
    spent,
    net: 16 * Number(bloom) - spent,
    impacts,
  }
  push(now, 'garden-result', structuredClone(g.last))
  publish(g, { cycle: g.cycle, action: bloom ? 'bloom' : 'miss', cost: spent })
}
// Called once per scheduled decision slot. Other slots go to ordinary activities.
export function takeGardenTurn(w, now, api, push, config = {}) {
  const g = w.garden,
    s = w.brain
  if (!g?.enabled || s.paused || s.flight || s.usage.turns >= s.limits.turns) return false
  const free = (id) => !s.agents[id].held && !w.members[id].until
  const eco = g.eco?.enabled ? g.eco : null
  if (!g.slot) {
    g.slot = true
    return eco ? skyTurn(w, now, api, push, free) : false
  }
  const ids = g.single ? [s.ids[0]] : s.ids
  if (!ids.some(free)) return false
  g.slot = false
  if (g.steps.length === 6) begin(g)
  const { advance, event, route, retire } = api
  advance(s)
  const n = g.steps.length + 1
  const pending = g.request
  const offer =
    pending &&
    free(pending.to) &&
    s.agents[pending.to].messages.some(
      (m) => m.source === 'garden' && m.root === pending.root && m.from === pending.from,
    )
      ? pending
      : null
  let id = offer?.to
  while (!id) {
    const candidate = ids[g.cursor++ % ids.length]
    if (free(candidate)) id = candidate
  }
  const a = s.agents[id]
  a.garden ??= fresh()
  for (const v of a.versions)
    if (v.status === 'active' && v.until <= a.turns) retire(s, id, v, 'expired')
  const peers =
    g.social && !pending && n < 6 && s.usage.messages < s.limits.messages && s.mail.length < 64
      ? ids.filter((x) => x !== id && free(x))
      : []
  const obs = {
    moisture: g.moisture,
    tended: g.tended,
    phase: n <= 3 ? g.weather : 'late',
    ...(eco ? { eco: true, energy: person(eco, id).energy, tool: eco.tool, water: eco.water } : {}),
    fixed: g.fixed,
    variant: config.variant,
    mix: config.mix ?? 0.5,
    force: config.forced?.[n - 1],
    predictor: g.fixed ? undefined : g.predictor,
    trust: g.learn || g.frozen,
  }
  const choice = select(
    obs,
    {
      garden: {
        cells: a.garden.cells,
        predictors: a.garden.predictors,
        general: a.garden.general,
        partners: a.garden.snapshot ?? a.garden.partners,
        turns: a.garden.turns,
      },
      versions: a.versions,
    },
    offer,
    peers,
    [0, 1, 2].map((i) => draw(g, 10 + 10 * g.steps.length + i)),
  )
  if (n === 1 && config.capture) config.capture(choice)
  const { context, action, peer, version } = choice
  const ask = action.startsWith('ask-')
  const cost = prices[ask ? 'ask' : action]
  const job = action === 'help' ? offer.job : jobs.includes(action) ? action : null
  const root = event(s, id, 'decision', '花盆 · ' + action, {
    source: 'garden',
    cycle: g.cycle,
    step: n,
    weather: g.weather,
    moisture: g.moisture,
    tended: g.tended,
    ...choice,
    reply: offer?.root,
    cost,
  }).id
  delete w.members[id].candidate
  s.usage.turns++
  a.turns++
  a.garden.turns++
  a.garden.spent += cost
  g.totals.spent += cost
  if (ask) {
    g.request = { root, from: id, to: peer, job: jobOf(action), deadline: Math.min(6, n + 2) }
    partner(a, peer).sent++
    g.totals.asked++
    route(s, id, peer, '花盆协作 · ' + g.request.job, 'garden', {
      root,
      cycle: g.cycle,
      job: g.request.job,
    })
  } else if (offer && action !== 'wait') {
    if (action === 'help') g.totals.helped++
    else g.totals.declined++
    event(s, offer.from, 'garden-reply', '协作答复 · ' + action, {
      source: 'garden',
      root: offer.root,
      from: id,
      reply: root,
    })
    g.request = null
  }
  if (g.request && n >= g.request.deadline) {
    const { from, to, root } = g.request
    event(s, from, 'garden-expired', '协作请求到期', { source: 'garden', root, to })
    g.totals.expired++
    publish(g, { cycle: g.cycle, id: from, peer: to, action: 'expired', cost: 0 })
    g.request = null
  }
  if (job === 'water') consume(eco?.creek, id)
  const effort = eco
    ? {
        energyDelta: labor(eco, id, job, cost, action === 'wait'),
        energy: person(eco, id).energy,
        water: eco.water,
        tool: eco.tool,
      }
    : {}
  applyJob(g, job)
  if (n === 3) drift(g, g.delta)
  const row = {
    ...(choice.predictor ? { predictor: choice.predictor } : {}),
    id,
    root,
    context,
    action,
    peer,
    reply: offer?.root,
    version,
    cost,
    job,
  }
  g.steps.push(row)
  push(now, 'garden-step', {
    ...effort,
    ...row,
    cycle: g.cycle,
    step: n,
    moisture: g.moisture,
    tended: g.tended,
    weather: g.weather,
  })
  publish(g, { cycle: g.cycle, id, action, peer, cost, job })
  if (n === 6) harvest(g, s, now, event, push, config)
  return true
}
export function gardenScene(w) {
  const g = w.garden
  if (!g?.enabled) return {}
  const last = g.last
  return {
    garden: {
      ...(g.eco?.enabled
        ? { eco: { ...publicEco(g.eco, w.brain.ids), ...creekScene(g.eco.creek) } }
        : {}),
      cycle: g.cycle,
      weather: g.weather,
      step: g.steps.length,
      moisture: g.moisture,
      tended: g.tended,
      paused: w.brain.paused,
      feed: g.feed.map(({ cycle, id, action, peer, cost, job }) => ({
        cycle,
        id,
        action,
        peer,
        cost,
        job,
      })),
      last: last
        ? {
            ...(g.eco?.enabled ? { berries: last.berries } : {}),
            cycle: last.cycle,
            weather: last.weather,
            moisture: last.moisture,
            tended: last.tended,
            bloom: last.bloom,
            spent: last.spent,
            net: last.net,
            impacts: last.impacts.map(({ id, action, impact, cost }) => ({ id, action, impact, cost })),
          }
        : null,
      request: g.request ? { from: g.request.from, to: g.request.to, job: g.request.job } : null,
    },
  }
}

function skyTurn(w, now, api, push, free) {
  const g = w.garden,
    e = g.eco,
    s = w.brain
  if (e.ordinary) {
    e.ordinary = false
    return false
  }
  const ids = s.ids.filter(free)
  if (!ids.length) return false
  e.ordinary = true
  const c = e.creek
  if (c?.enabled) {
    c.next = !c.next
    if (!c.next) return creekTurn(w, now, api, push, ids, (i) => draw(g, 800000 + c.t * 10 + i))
  }
  api.advance(s)
  const id = ids[e.cursor++ % ids.length],
    a = s.agents[id]
  delete w.members[id].candidate
  a.garden ??= fresh()
  for (const v of a.versions)
    if (v.status === 'active' && v.until <= a.turns) api.retire(s, id, v, 'expired')
  const p = person(e, id)
  const peers = g.social ? ids.filter((x) => x !== id && person(e, x).berries < 3) : []
  const context = ['sky', g.weather, +nightAt(e.turns), +(e.focus > 0), +(p.energy < 4)].join('-')
  const choices = options(e, id, peers)
  const rng = (i) => draw(g, 100 + e.turns * 6 + i)
  const scores = choices.map((m) => value(a, context, m) + (guidance(a, context, m)?.bias ?? 0))
  const explore = rng(0) < 0.22
  const pool = choices.filter((_, i) => explore || scores[i] === Math.max(...scores))
  const action = pool[Math.floor(rng(1) * pool.length)]
  const peer = action === 'share' ? peers[Math.floor(rng(2) * peers.length)] : undefined
  const version = guidance(a, context, action)?.id
  const base = { source: 'ecology', cycle: g.cycle, context, action, version }
  const stock = () => ({ water: e.water, tool: e.tool, ripe: e.ripe, focus: e.focus, ...p })
  const root = api.event(s, id, 'decision', '共用工坊 · ' + action, {
    ...base,
    stock: stock(),
    choices,
    scores,
    explore,
  }).id
  a.turns++
  s.usage.turns++
  if (action === 'align') consume(c, id)
  const { id: actor, ...result } = perform(e, id, action, peer, g.weather, [rng(3), rng(4)], root)
  if (result.peer)
    api.event(s, result.peer, 'exchange', '工坊 · ' + result.outcome, {
      source: 'ecology',
      from: id,
      intent: root,
      reference: result.reference,
      outcome: result.outcome,
      reading: result.reading,
    })
  const cell = (a.garden.cells[cellKey(context, action)] ??= { n: 0, value: 0 })
  const before = cell.value
  cell.n++
  if (g.learn) cell.value = round(before + 0.28 * (result.reward - before))
  const status = result.reward > 0 ? 'success' : result.reward < 0 ? 'failure' : 'skipped'
  api.event(s, id, 'feedback', '工坊 · ' + result.outcome, {
    ...base,
    ...result,
    intent: root,
    stock: stock(),
    reason: result.outcome,
    status,
    before,
    after: cell.value,
  })
  push(now, 'ecology', { id: actor, ...result, intent: root, stock: stock() })
  return true
}
