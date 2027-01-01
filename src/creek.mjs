// A private extension of the existing workshop, advanced only inside the host transaction.
import { energy, person } from './ecology.mjs'
const zones = ['bank', 'ridge']
const round = (x) => Math.round(x * 10000) / 10000
export function createCreek() {
  return {
    schema: 1,
    enabled: true,
    next: true,
    t: 0,
    cursor: 0,
    stock: [2, 2],
    people: {},
    pending: {},
    pieces: [],
    ready: 0,
    remaining: 0,
    tagged: 0,
    used: 0,
    feed: [],
    season: 'wet',
    storm: false,
    stats: {
      found: 0,
      empty: 0,
      laid: 0,
      opened: 0,
      added: 0,
      used: 0,
      other: 0,
      letters: 0,
      received: 0,
      checked: 0,
      confirmed: 0,
      asked: 0,
      refused: 0,
      expired: 0,
      joint: 0,
      traded: 0,
      rest: 0,
      spent: 0,
    },
  }
}
function diary(c, id) {
  return (c.people[id] ??= { stone: 0, notes: {}, relations: {}, values: {} })
}
function relation(d, id, amount) {
  if (id) d.relations[id] = round(0.7 * (d.relations[id] ?? 0) + 0.3 * amount)
}
function learn(d, key, reward, on) {
  const before = d.values[key] ?? 0
  if (on) d.values[key] = round(before + 0.25 * (reward - before))
  return { before, after: d.values[key] ?? 0 }
}
function show(c, id, action, peer) {
  c.feed = [...c.feed, { t: c.t, id, action, peer }].slice(-6)
}
export function creekScene(c) {
  if (!c?.enabled) return {}
  const { t, season, storm, remaining, ready, stats } = c
  return {
    creek: {
      t,
      season,
      storm,
      remaining,
      delay: Math.max(0, ready - t),
      parts: c.pieces.length,
      added: stats.added,
      used: stats.used,
      other: stats.other,
      opened: stats.opened,
      feed: c.feed.map(({ t, id, action, peer }) => ({ t, id, action, peer })),
    },
  }
}
// Weather is visible. Stock and the indexed draws are not part of policy input.
function change(c, weather, rng) {
  c.t++
  c.season = Math.floor((c.t - 1) / 24) % 2 ? 'dry' : 'wet'
  c.storm = rng(0) < (weather === 'rain' ? 0.13 : 0.04)
  for (let i = 0; i < 2; i++) {
    const favored = (c.season === 'wet') === (i === 0)
    const chance = (favored ? 0.22 : 0.035) + (weather === 'rain' && i === 0 ? 0.09 : 0)
    if (c.storm) c.stock[i] = Math.max(0, c.stock[i] - 2)
    else if (rng(i + 1) < chance) c.stock[i] = Math.min(4, c.stock[i] + 1)
  }
}
// Only water that actually entered storage can be credited. Count it first
// while the channel is active. This convention is not causal attribution.
export function consume(c, id) {
  if (!c?.tagged || !c.remaining) return
  c.tagged--
  if (!c.enabled) return
  c.used++
  c.stats.used++
  if (!c.pieces.some((p) => p.id === id)) c.stats.other++
}
function flow(c, e, s, event, log, on, returns) {
  if (!c.ready || c.t < c.ready) return
  if (c.t === c.ready) {
    c.remaining = 8
    c.stats.opened++
    show(c, null, 'open')
  }
  if (c.t - c.ready < 8) {
    c.remaining = 8 - (c.t - c.ready)
    const volume = returns && e.water < 6 ? 1 : 0
    e.water += volume
    e.totals.filled += volume
    c.stats.added += volume
    c.tagged += volume
    log('flow', { volume, water: e.water, remaining: c.remaining })
    return
  }
  c.remaining = 0
  for (const part of c.pieces) {
    const reward = round(c.used / 8)
    const details = {
      source: 'creek',
      intent: part.root,
      used: c.used,
      reward,
      ...learn(diary(c, part.id), part.key, reward, on),
    }
    event(s, part.id, 'creek-return', '引水渠 · 结算', details)
  }
  log('wear', { used: c.used, roots: c.pieces.map((p) => p.root) })
  show(c, null, 'wear')
  c.ready = c.used = c.tagged = 0
  c.pieces = []
}
function expire(c, s, event) {
  for (const [id, p] of Object.entries(c.pending)) {
    if (p.until >= c.t) continue
    delete c.pending[id]
    c.stats.expired++
    event(s, p.from, 'creek-expired', '溪谷 · 已过期', { source: 'creek', intent: p.root, to: id })
  }
  for (const d of Object.values(c.people))
    for (const z of zones) if (d.notes[z]?.until < c.t) delete d.notes[z]
}
function deliver(c, s, id, event) {
  const d = diary(c, id),
    a = s.agents[id]
  for (const m of a.messages) {
    if (m.source !== 'creek' || m.type !== 'map' || m.until < c.t || m.id <= (d.read ?? 0)) continue
    d.read = m.id
    if (!zones.includes(m.zone) || !Number.isInteger(m.seen) || m.seen <= (d.notes[m.zone]?.seen ?? -1))
      continue
    d.notes[m.zone] = { seen: m.seen, until: m.until, rich: m.rich, from: m.from, root: m.origin }
    c.stats.received++
    event(s, id, 'creek-note', '溪谷 · 收到线索', {
      source: 'creek',
      message: m.id,
      ...d.notes[m.zone],
      zone: m.zone,
    })
  }
}
// Copy primitives into an observation boundary. No references to other diaries,
// regional inventory, future draws or reward functions cross this boundary.
export function visible(e, id, ids, weather, canSend, offer) {
  const c = e.creek,
    p = person(e, id),
    d = diary(c, id)
  const notes = {}
  for (const z of zones) if (d.notes[z]?.until >= c.t) notes[z] = { ...d.notes[z] }
  const candidates = ids.filter((x) => x !== id)
  return {
    weather,
    season: c.season,
    storm: c.storm,
    energy: p.energy,
    berries: p.berries,
    stone: d.stone,
    water: e.water,
    parts: c.pieces.length,
    notes,
    relations: { ...d.relations },
    values: { ...d.values },
    canSend,
    candidates,
    offer: offer ? { type: offer.type, from: offer.from, zone: offer.zone } : null,
  }
}
const price = {
  explore: 1,
  gather: 2,
  build: 2,
  invite: 1,
  join: 1,
  trade: 0,
  swap: 0,
  ask: 0,
  tell: 0,
  decline: 0,
  rest: 0,
}
function actions(o) {
  const list = ['rest']
  const own = zones.filter((z) => o.notes[z] && !o.notes[z].from)
  if (o.offer) {
    list.push('decline')
    if (o.offer.type === 'invite' && o.energy) list.push('join')
    if (o.offer.type === 'trade' && o.stone && o.berries < 3) list.push('swap')
    if (o.offer.type === 'ask' && o.canSend) for (const z of own) list.push('tell:' + z)
  }
  if (o.energy >= 2 && o.stone && o.parts < 2) list.push('build')
  const send = o.canSend && o.candidates.length
  if (send && !o.offer) {
    if (o.berries && o.stone < 3) list.push('trade')
    list.push('ask')
    for (const z of own) list.push('tell:' + z)
  }
  for (const z of zones) {
    if (o.energy) list.push('explore:' + z)
    if (o.notes[z] && o.energy >= 2 && o.stone < 3) list.push('gather:' + z)
    if (o.energy && send && !o.offer) list.push('invite:' + z)
  }
  return list
}
export function decide(o, r) {
  const options = actions(o)
  const random = r[0] < 0.24
  const pick = (xs, n) => xs[Math.floor(n * xs.length)]
  const trust = (x) => o.relations[x] ?? 0
  const best = (xs, values, n) =>
    pick(
      xs.filter((_, i) => random || values[i] === Math.max(...values)),
      n,
    )
  const peer = o.candidates.length ? best(o.candidates, o.candidates.map(trust), r[2]) : null
  const candidates = options.map((option) => {
    const [act, z] = option.split(':')
    const note = o.notes[z]
    const reply = ['decline', 'swap', 'join'].includes(act) || (act === 'tell' && o.offer)
    const who = reply ? o.offer.from : ['tell', 'ask', 'trade', 'invite'].includes(act) ? peer : null
    const key = [
      option,
      o.season,
      act === 'gather'
        ? Number(note.rich)
        : act === 'build'
          ? Number(o.water < 3)
          : act === 'explore'
            ? o.weather
            : Number(o.energy < 3),
    ].join('/')
    const social = act === 'decline' ? -trust(who) : act === 'gather' ? trust(note.from) : trust(who)
    const score = (o.values[key] ?? 0) + 0.2 * social
    return { act, z, who, key, score }
  })
  return {
    ...best(
      candidates,
      candidates.map((x) => x.score),
      r[1],
    ),
    random,
    options,
  }
}
function observe(c, id, z, root, ttl, on) {
  const d = diary(c, id),
    old = d.notes[z],
    rich = c.stock[zones.indexOf(z)] > 0
  if (old?.from) {
    c.stats.checked++
    if (old.rich === rich) c.stats.confirmed++
    if (on) relation(d, old.from, old.rich === rich ? 1 : -1)
  }
  d.notes[z] = { root, rich, seen: c.t, until: c.t + ttl }
  return rich
}
function execute(c, e, s, id, choice, offer, api, root, on) {
  const { act, z, who, key } = choice,
    d = diary(c, id),
    p = person(e, id),
    t = c.stats
  const ttl = c.short ? s.ids.length : 3 * s.ids.length + 3
  const cost = price[act]
  energy(e, id, -cost)
  t.spent += cost
  let gain = 0,
    result = act,
    reference = offer?.root
  if (act === 'rest') {
    gain = energy(e, id, 3) * 0.04
    t.rest++
  }
  if (act === 'explore' || act === 'gather') {
    const i = zones.indexOf(z)
    const prior = d.notes[z]
    reference = prior?.root
    const rich = observe(c, id, z, root, ttl, on)
    if (act === 'gather') {
      if (rich) {
        c.stock[i]--
        d.stone++
        t.found++
        gain = 0.65
        d.notes[z].rich = c.stock[i] > 0
      } else {
        t.empty++
        result = 'empty'
      }
    } else gain = rich ? 0.22 : 0.05
  }
  if (act === 'build') {
    d.stone--
    t.laid++
    c.pieces.push({ id, root, key })
    if (c.pieces.length === 2) c.ready = c.t + 3
  }
  if (['ask', 'trade', 'invite'].includes(act)) {
    if (c.pending[who]) result = 'busy'
    else {
      const until = c.t + s.ids.length + 2
      c.pending[who] = { type: act, from: id, zone: z, root, until }
      api.route(s, id, who, '溪谷 · ' + act, 'creek', { type: act, zone: z, root, until })
      t.asked++
    }
  }
  if (act === 'tell') {
    const n = d.notes[z]
    api.route(s, id, who, '溪谷 · 线索', 'creek', {
      type: 'map',
      zone: z,
      root,
      origin: n.root,
      rich: n.rich,
      seen: n.seen,
      until: n.until,
    })
    t.letters++
  }
  if (offer && ['tell', 'join', 'swap', 'decline'].includes(act)) {
    delete c.pending[id]
    const other = diary(c, who),
      b = person(e, who)
    if (act === 'join') {
      observe(c, id, offer.zone, root, ttl, on)
      observe(c, who, offer.zone, root, ttl, on)
      gain = 0.2
      t.joint++
    }
    if (act === 'swap') {
      if (!b.berries || other.stone >= 3) result = 'lapsed'
      else {
        d.stone--
        other.stone++
        b.berries--
        p.berries++
        gain = 0.25
        t.traded++
      }
    }
    if (act === 'decline') t.refused++
    const benefit = result === 'lapsed' ? 0 : act === 'decline' ? -0.4 : 0.4
    const prior = other.relations[id] ?? 0
    if (on) relation(other, id, benefit)
    api.event(s, who, 'creek-reply', '溪谷 · ' + result, {
      source: 'creek',
      intent: offer.root,
      from: id,
      reply: root,
      result,
      prior,
      trust: other.relations[id] ?? 0,
    })
  }
  const reward = round(gain - 0.09 * cost)
  return { result, reference, cost, reward, ...learn(d, key, reward, on) }
}

// The test harness can replace only the decision function. Operator/HTTP input
// never reaches this argument or the study switches.
export function creekTurn(w, now, api, push, ids, rng, policy = decide) {
  const g = w.garden,
    e = g.eco,
    c = e.creek,
    s = w.brain
  const on = g.learn && c.learn !== false
  const log = (action, data) => push(now, 'creek', { tick: c.t, action, ...data })
  api.advance(s)
  change(c, g.weather, rng)
  expire(c, s, api.event)
  flow(c, e, s, api.event, log, on, c.returns !== false)
  const id = ids[c.cursor++ % ids.length],
    a = s.agents[id]
  delete w.members[id].candidate
  for (const v of a.versions)
    if (v.status === 'active' && v.until <= a.turns) api.retire(s, id, v, 'expired')
  deliver(c, s, id, api.event)
  const pending = c.pending[id]
  const offer =
    pending &&
    ids.includes(pending.from) &&
    a.messages.some(
      (m) =>
        m.source === 'creek' &&
        m.root === pending.root &&
        m.from === pending.from &&
        m.type === pending.type,
    )
      ? pending
      : null
  const canSend =
    g.social && c.social !== false && s.usage.messages < s.limits.messages && s.mail.length < 64
  const view = visible(e, id, ids, g.weather, canSend, offer)
  const choice = policy(structuredClone(view), [rng(4), rng(5), rng(6)])
  const { act, z, who, key, score, random } = choice
  if (
    !actions(view).includes(z ? act + ':' + z : act) ||
    (['ask', 'trade', 'invite', 'tell'].includes(act) && !offer && !view.candidates.includes(who)) ||
    (['decline', 'join', 'swap', 'tell'].includes(act) && offer && who !== offer.from)
  )
    throw Error('unavailable creek action')
  const root = api.event(s, id, 'decision', '溪谷 · ' + act, {
    source: 'creek',
    tick: c.t,
    action: act,
    zone: z,
    peer: who,
    key,
    score,
    random,
    season: view.season,
    weather: view.weather,
    energy: view.energy,
    stone: view.stone,
    notes: view.notes,
    relations: view.relations,
    options: actions(view),
    origin: 'autonomous',
  }).id
  a.turns++
  s.usage.turns++
  const outcome = execute(c, e, s, id, choice, offer, api, root, on)
  const d = diary(c, id)
  api.event(s, id, 'creek-outcome', '溪谷 · ' + outcome.result, {
    source: 'creek',
    tick: c.t,
    intent: root,
    action: act,
    zone: z ?? (act === 'join' ? offer.zone : undefined),
    peer: who,
    stone: d.stone,
    relations: { ...d.relations },
    notes: structuredClone(d.notes),
    ...outcome,
  })
  show(c, id, outcome.result, who)
  log(outcome.result, { id, peer: who, intent: root, cost: outcome.cost })
  return true
}
