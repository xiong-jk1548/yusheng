// Isolated sandbox for ecology + creek experiments.
// Never modifies src/creek.mjs, src/garden.mjs, src/ecology.mjs, or src/shared-home.mjs.
import assert from 'node:assert/strict'
import { newWorld, pulse, due } from '../../src/shared-home.mjs'
import { createGarden } from '../../src/garden.mjs'
import { createEco, energy, person } from '../../src/ecology.mjs'
import { createCreek, decide as nativeDecide } from '../../src/creek.mjs'
import { householdEvents } from '../../src/nursery.mjs'

const zones = ['bank', 'ridge']
const round = (x) => Math.round(x * 10000) / 10000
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

export const defaultLayout = {
  initial: (ids) => Object.fromEntries(ids.map((id) => [id, { x: 0, y: 0, room: 'lounge' }])),
  plan: () => null,
}

// Identical RNG as src/garden.mjs
function gardenDraw(g, stream) {
  let x = g.seed ^ Math.imul(g.cycle, 0x9e3779b9) ^ Math.imul(stream, 0x85ebca6b)
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

function diary(c, id) {
  return (c.people[id] ??= { stone: 0, notes: {}, relations: {}, values: {} })
}

function guard(v) {
  if (!Number.isFinite(v)) throw Error('Non-finite creek weight')
  return Math.max(-4, Math.min(4, round(v)))
}

function relation(d, id, amount) {
  if (id) d.relations[id] = round(0.7 * (d.relations[id] ?? 0) + 0.3 * amount)
}

function learnNative(d, key, reward, on) {
  const before = d.values[key] ?? 0
  if (on) d.values[key] = round(before + 0.25 * (reward - before))
  return { before, after: d.values[key] ?? 0 }
}

function vKeyOf(o) {
  return [o.season, Number(o.water < 3), Number(o.energy < 3), Number(o.stone > 0)].join('/')
}

function learnCredit(d, key, vKey, reward, on, tracker) {
  d.vState ??= {}
  d.visits ??= {}
  const vPred = d.vState[vKey] ?? 0
  const aPred = d.values[key] ?? 0
  if (on) {
    const nextV = guard(vPred + 0.2 * (reward - vPred))
    const nextA = guard(aPred + 0.25 * (reward - (vPred + aPred)))
    d.vState[vKey] = nextV
    d.values[key] = nextA
    if (tracker) {
      tracker.maxAbsWeight = Math.max(tracker.maxAbsWeight, Math.abs(nextV), Math.abs(nextA))
      if (Math.abs(nextV) >= 4 || Math.abs(nextA) >= 4) tracker.clamped = true
    }
  }
  return { before: aPred, after: d.values[key] ?? 0 }
}

function applyLearn(c, d, key, vKey, reward, on, creditFix, tracker) {
  return creditFix
    ? learnCredit(d, key, vKey, reward, on, tracker)
    : learnNative(d, key, reward, on)
}

function show(c, id, action, peer) {
  c.feed = [...c.feed, { t: c.t, id, action, peer }].slice(-6)
}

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

function flow(c, e, s, event, log, on, returns, creditFix, tracker) {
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
    const base = c.used / 8
    const reward = creditFix
      ? round(part.settled ? base : base - 0.18)
      : round(base)
    const details = {
      source: 'creek',
      intent: part.root,
      used: c.used,
      reward,
      ...applyLearn(c, diary(c, part.id), part.key, part.vKey, reward, on, creditFix, tracker),
    }
    event(s, part.id, 'creek-return', '引水渠 · 结算', details)
  }
  log('wear', { used: c.used, roots: c.pieces.map((p) => p.root) })
  show(c, null, 'wear')
  c.ready = c.used = c.tagged = 0
  c.pieces = []
}

function expire(c, s, event, on, { creditFix, socialFix }, tracker) {
  for (const [id, p] of Object.entries(c.pending)) {
    if (p.until >= c.t) continue
    delete c.pending[id]
    c.stats.expired++
    if (socialFix && p.key) {
      const costPenalty = -0.09 * (price[p.type] ?? 0)
      applyLearn(c, diary(c, p.from), p.key, p.vKey, round(-0.05 + costPenalty), on, creditFix, tracker)
    }
    event(s, p.from, 'creek-expired', '溪谷 · 已过期', { source: 'creek', intent: p.root, to: id })
  }
  if (creditFix) {
    for (const part of c.pieces) {
      if (!part.settled && c.t - part.t > 16) {
        applyLearn(c, diary(c, part.id), part.key, part.vKey, -0.18, on, true, tracker)
        part.settled = true
      }
    }
  }
  for (const d of Object.values(c.people))
    for (const z of zones) if (d.notes[z]?.until < c.t) delete d.notes[z]
}

function deliver(c, s, id, event) {
  const d = diary(c, id)
  const a = s.agents[id]
  for (const m of a.messages) {
    if (m.source !== 'creek' || m.type !== 'map' || m.until < c.t || m.id <= (d.read ?? 0)) continue
    d.read = m.id
    if (!zones.includes(m.zone) || !Number.isInteger(m.seen) || m.seen <= (d.notes[m.zone]?.seen ?? -1))
      continue
    d.notes[m.zone] = {
      seen: m.seen,
      until: m.until,
      rich: m.rich,
      from: m.from,
      root: m.origin,
      ...(m.shareKey ? { shareKey: m.shareKey, shareVKey: m.shareVKey } : {}),
    }
    c.stats.received++
    event(s, id, 'creek-note', '溪谷 · 收到线索', {
      source: 'creek',
      message: m.id,
      ...d.notes[m.zone],
      zone: m.zone,
    })
  }
}

function visible(e, id, ids, weather, canSend, offer) {
  const c = e.creek
  const p = person(e, id)
  const d = diary(c, id)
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
    visits: d.visits ? { ...d.visits } : undefined,
    canSend,
    candidates,
    offer: offer ? { type: offer.type, from: offer.from, zone: offer.zone } : null,
  }
}

function actionsFor(o, socialFix) {
  const own = zones.filter((z) => o.notes[z] && !o.notes[z].from)
  if (socialFix && o.offer) {
    const replyList = ['decline']
    if (o.offer.type === 'invite' && o.energy) replyList.push('join')
    if (o.offer.type === 'trade' && o.stone && o.berries < 3) replyList.push('swap')
    if (o.offer.type === 'ask' && o.canSend) for (const z of own) replyList.push('tell:' + z)
    return replyList
  }
  const list = ['rest']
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

export function decideSandbox(o, r, { creditFix, socialFix }) {
  if (!creditFix && !socialFix) return nativeDecide(o, r)
  const options = actionsFor(o, socialFix)
  const vKey = vKeyOf(o)
  const eps = creditFix
    ? Math.max(0.05, 0.24 / Math.sqrt(1 + (o.visits?.[vKey] ?? 0) / 10))
    : 0.24
  const random = r[0] < eps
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
    vKey,
    random,
    options,
  }
}

function observe(c, id, z, root, ttl, on, { creditFix, socialFix }, tracker) {
  const d = diary(c, id)
  const old = d.notes[z]
  const rich = c.stock[zones.indexOf(z)] > 0
  if (old?.from) {
    c.stats.checked++
    const match = old.rich === rich
    if (match) c.stats.confirmed++
    if (on) relation(d, old.from, match ? 1 : -1)
    if (socialFix && old.shareKey) {
      applyLearn(c, diary(c, old.from), old.shareKey, old.shareVKey, match ? 0.2 : -0.15, on, creditFix, tracker)
    }
  }
  d.notes[z] = { root, rich, seen: c.t, until: c.t + ttl }
  return rich
}

function execute(c, e, s, id, choice, offer, api, root, on, cfg, tracker) {
  const { creditFix, socialFix } = cfg
  const { act, z, who, key } = choice
  const vKey = choice.vKey
  const d = diary(c, id)
  const p = person(e, id)
  const t = c.stats
  const ttl = c.short ? s.ids.length : 3 * s.ids.length + 3
  const cost = price[act]
  energy(e, id, -cost)
  t.spent += cost
  let gain = 0
  let result = act
  let reference = offer?.root
  let deferLearn = false

  if (creditFix) {
    d.visits ??= {}
    d.visits[vKey] = (d.visits[vKey] ?? 0) + 1
  }

  if (act === 'rest') {
    gain = energy(e, id, 3) * 0.04
    t.rest++
  }
  if (act === 'explore' || act === 'gather') {
    const i = zones.indexOf(z)
    const prior = d.notes[z]
    reference = prior?.root
    const rich = observe(c, id, z, root, ttl, on, cfg, tracker)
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
    c.pieces.push({ id, root, key, vKey, t: c.t, settled: false })
    if (c.pieces.length === 2) c.ready = c.t + 3
    if (creditFix) deferLearn = true
  }
  if (['ask', 'trade', 'invite'].includes(act)) {
    if (c.pending[who]) result = 'busy'
    else {
      const until = c.t + (socialFix ? 2 * s.ids.length + 4 : s.ids.length + 2)
      c.pending[who] = {
        type: act,
        from: id,
        zone: z,
        root,
        until,
        ...(socialFix ? { key, vKey } : {}),
      }
      api.route(s, id, who, '溪谷 · ' + act, 'creek', { type: act, zone: z, root, until })
      t.asked++
      if (socialFix) deferLearn = true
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
      ...(socialFix ? { shareKey: key, shareVKey: vKey } : {}),
    })
    t.letters++
  }
  if (offer && ['tell', 'join', 'swap', 'decline'].includes(act)) {
    delete c.pending[id]
    const other = diary(c, who)
    const b = person(e, who)
    if (act === 'join') {
      observe(c, id, offer.zone, root, ttl, on, cfg, tracker)
      observe(c, who, offer.zone, root, ttl, on, cfg, tracker)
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
    if (socialFix && offer.key) {
      const reqCost = -0.09 * (price[offer.type] ?? 0)
      const outcomeGain =
        act === 'join'
          ? 0.2
          : act === 'swap'
            ? result === 'lapsed'
              ? 0
              : 0.25
            : act === 'tell'
              ? 0.15
              : -0.1
      applyLearn(c, other, offer.key, offer.vKey, round(outcomeGain + reqCost), on, creditFix, tracker)
    }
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
  const learnInfo = deferLearn
    ? { before: d.values[key] ?? 0, after: d.values[key] ?? 0 }
    : applyLearn(c, d, key, vKey, reward, on, creditFix, tracker)
  return { result, reference, cost, reward, ...learnInfo }
}

function sandboxCreekTurn(w, now, api, push, ids, rng, cfg, tracker) {
  const g = w.garden
  const e = g.eco
  const c = e.creek
  const s = w.brain
  const on = g.learn && c.learn !== false
  const log = (action, data) => push(now, 'creek', { tick: c.t, action, ...data })
  api.advance(s)
  change(c, g.weather, rng)
  expire(c, s, api.event, on, cfg, tracker)
  flow(c, e, s, api.event, log, on, c.returns !== false, cfg.creditFix, tracker)
  const id = ids[c.cursor++ % ids.length]
  const a = s.agents[id]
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
  const choice = decideSandbox(structuredClone(view), [rng(4), rng(5), rng(6)], cfg)
  const { act, z, who, key, score, random } = choice
  const legal = actionsFor(view, cfg.socialFix)
  if (
    !legal.includes(z ? act + ':' + z : act) ||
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
    options: legal,
    origin: 'autonomous',
  }).id
  a.turns++
  s.usage.turns++
  const outcome = execute(c, e, s, id, choice, offer, api, root, on, cfg, tracker)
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

function trimWorld(w) {
  const s = w.brain
  for (const a of Object.values(s.agents)) {
    a.events = a.events.slice(-96)
    a.messages = a.messages.slice(-48)
    a.versions = a.versions.filter((v, i) => v.status === 'active' || i >= a.versions.length - 24)
  }
  s.logs = s.logs.slice(-16)
  w.recent = w.recent.slice(-128)
  w.history = w.history.slice(-128)
  w.version++
}

function pushEvent(w, now, kind, details) {
  w.history.push({ at: now, kind, ...details })
}

export function runCoupledWorld({ seed, config = {}, steps = 4800 }) {
  const {
    creditFix = false,
    socialFix = false,
    forceSandbox = false,
    learn = true,
    social = true,
    returns = true,
  } = config
  const w = newWorld(['a', 'b', 'c', 'd'], defaultLayout, 0)
  w.brain.config.seed = seed
  const g = (w.garden = createGarden({ seed }))
  const e = (g.eco = createEco())
  const c = (e.creek = Object.assign(createCreek(), { learn, social, returns }))
  const tracker = { maxAbsWeight: 0, clamped: false }
  const windows = []

  for (let i = 1; i <= steps; i++) {
    const now = due(w)
    const s = w.brain
    const free = (id) => !s.agents[id].held && !w.members[id].until
    const ids = s.ids.filter(free)
    const interceptCreek =
      (forceSandbox || creditFix || socialFix) &&
      now >= w.next &&
      !w.motion &&
      !s.paused &&
      s.usage.turns < s.limits.turns &&
      g.enabled &&
      !s.flight &&
      !g.slot &&
      e.enabled &&
      !e.ordinary &&
      ids.length > 0 &&
      c.enabled &&
      c.next

    if (interceptCreek) {
      const day = Math.floor(now / 86400000)
      if (day > w.budgetDay) {
        for (const k of Object.keys(w.prior)) {
          w.prior[k] += s.usage[k]
          s.usage[k] = 0
        }
        w.budgetDay = day
      }
      w.next = now + w.period
      g.slot = true
      e.ordinary = true
      c.next = false
      sandboxCreekTurn(
        w,
        now,
        householdEvents,
        (...args) => pushEvent(w, ...args),
        ids,
        (k) => gardenDraw(g, 800000 + c.t * 10 + k),
        { creditFix, socialFix },
        tracker,
      )
      trimWorld(w)
    } else {
      pulse(w, now, defaultLayout)
    }

    const people = Object.values(c.people)
    assert.equal(
      people.reduce((n, p) => n + p.stone, 0),
      c.stats.found - c.stats.laid,
      `stone conservation seed=${seed} step=${i}`,
    )
    assert(people.every((p) => p.stone >= 0 && p.stone <= 3))
    assert(c.stock.every((x) => x >= 0 && x <= 4))
    assert.equal(e.water, 6 + e.totals.filled - e.totals.used, `water conservation seed=${seed} step=${i}`)
    assert.equal(
      e.totals.picked - e.totals.eaten,
      Object.values(e.people).reduce((n, p) => n + p.berries, 0),
      `berry conservation seed=${seed} step=${i}`,
    )
    assert(e.water >= 0 && e.water <= 6 && c.tagged <= e.water && c.stats.used <= c.stats.added)

    if (i % 2400 === 0) {
      windows.push({
        ...c.stats,
        blooms: g.totals.blooms,
        clear: e.totals.clear,
        refill: e.totals.filled - c.stats.added,
        turns: w.prior.turns + w.brain.usage.turns,
        messages: w.prior.messages + w.brain.usage.messages,
      })
    }
  }

  assert.equal(c.t, steps / 8)
  assert.equal(g.cycle, steps / 12)
  assert.equal(w.prior.turns + w.brain.usage.turns, steps)
  assert.equal(w.brain.usage.calls, 0)
  return {
    seed,
    half: windows[0],
    end: windows[1],
    meta: { maxAbsWeight: tracker.maxAbsWeight, clamped: tracker.clamped },
  }
}
