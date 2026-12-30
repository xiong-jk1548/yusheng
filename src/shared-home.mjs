import { energy, person } from './ecology.mjs'
import { gardenScene, takeGardenTurn, gardenPolicy } from './garden.mjs'
// The transactional host supplies a clock, navigation and an opaque lease hash.
// No animation receipt or addressable coordinates accepted from a visitor.
import { createHome, apply, digest, inspect, householdEvents } from './nursery.mjs'
const { event, route, gesture, settle } = householdEvents
export class WorldError extends Error {
  constructor(message, status = 409) {
    super(message)
    this.status = status
  }
}
function requireThat(value, msg, status) {
  if (!value) throw new WorldError(msg, status)
}
export function newWorld(ids, layout, now, period = 30000) {
  requireThat(Number.isInteger(period) && period >= 1500 && period <= 3600000, 'invalid period')
  const brain = createHome({ ids, host: true, turns: 100000, messages: 100000 })
  const positions = layout.initial(ids)
  const members = Object.fromEntries(
    ids.map((id) => {
      brain.agents[id].room = positions[id].room
      return [
        id,
        {
          ...positions[id],
          revision: 1,
          action: positions[id].room === 'rest' ? 'rest' : 'idle',
          until: 0,
        },
      ]
    }),
  )
  return {
    schema: 1,
    version: 1,
    budgetDay: Math.floor(now / 86400000),
    prior: { turns: 0, messages: 0, guides: 0 },
    period,
    next: now + period,
    brain,
    members,
    motion: null,
    recent: [],
    history: [],
    counts: { arrivals: 0, interruptions: 0, attention: 0, expired: 0, missed: 0 },
  }
}
const push = (w, now, kind, details) => w.history.push({ at: now, kind, ...details })
const member = (w, id) => w.members[id]
const free = (p) => {
  p.action = p.room === 'rest' ? 'rest' : 'idle'
  p.until = 0
  delete p.lock
  p.revision++
}
function stop(w, now, why) {
  const m = w.motion,
    s = w.brain
  const p = member(w, m.agent)
  // A visitor interruption freezes at the last committed waypoint. The host
  // never derives new coordinates from a pointer or a submitted position.
  const end = m.path.at(-1)
  if (!why) {
    if(w.garden?.enabled&&w.garden.eco?.enabled){
      const delta=energy(w.garden.eco,m.agent,m.action==='rest'?4:-1)
      event(s,m.agent,'effort','行程体力',{intent:m.id,delta})
    }
    p.x = end.x
    p.y = end.y
    if (m.target) s.agents[m.agent].relations[m.target].visits++
    w.counts.arrivals++
    if (p.room !== 'rest') p.candidate = { flight: s.flight, expires: now + 30000 }
    // Factual notices are not peer success reports or learning targets.
    if (
      s.agents[m.agent].turns % 3 === 0 &&
      s.mail.length < 64 &&
      s.usage.messages < s.limits.messages
    ) {
      const to = m.target || s.ids[(s.ids.indexOf(m.agent) + 1) % s.ids.length]
      route(s, m.agent, to, '家园位置 · ' + p.room, 'world', { root: m.id })
    }
  } else w.counts.interruptions++
  const detail = {
    intent: m.id,
    action: m.action,
    reason: why || 'arrived',
    source: 'world',
    room: p.room,
  }
  event(s, m.agent, 'world', why ? '行动中断 · ' + why : '世界行动完成 · 未评分', detail)
  push(w, now, 'end', { id: m.agent, ...detail })
  if (m.target) member(w, m.target).revision++
  free(p)
  w.motion = null
  s.flight = null
}
function start(w, now, layout) {
  const s = w.brain
  const rooms = Object.fromEntries(s.ids.map((id) => [id, member(w, id).room]))
  if (s.ids.every((id) => s.agents[id].held)) return
  const hour = new Date(now).getUTCHours()
  const intent = apply(
    s,
    { op: 'cast', rooms, context: hour >= 6 && hour < 18 ? 'clear' : 'cloudy' },
    false,
  )
  if(w.garden?.enabled&&w.garden.eco?.enabled&&intent.action!=='rest'&&!person(w.garden.eco,intent.agent).energy){
    energy(w.garden.eco,intent.agent,2)
    event(s,intent.agent,'effort','体力不足，原地休息',{intent:intent.id,delta:2})
    s.flight=null
    delete member(w,intent.agent).candidate
    return
  }
  const plan = layout.plan(w.members, intent)
  const p = member(w, intent.agent)
  delete p.candidate
  if (!plan) {
    event(s, intent.agent, 'world', '无可用路径 · 未评分', { source: 'world', intent: intent.id })
    push(w, now, 'blocked', { id: intent.agent, intent: intent.id })
    s.flight = null
    p.revision++
    return
  }
  for (const [id, pos] of Object.entries(plan.changes)) {
    const other = member(w, id)
    Object.assign(other, pos)
    free(other)
    delete other.candidate
    s.agents[id].room = pos.room
  }
  if (intent.target) member(w, intent.target).revision++
  const path = plan.path
  const length = path.slice(1).reduce((n, b, i) => n + Math.hypot(path[i].x - b.x, path[i].y - b.y), 0)
  const arrive = now + Math.min(Math.round(w.period * 0.6), Math.ceil((1000 * length) / 86))
  const end = arrive + Math.min(2200, Math.floor(w.period * 0.3))
  w.motion = { ...intent, path, start: now, arrive, end }
  p.action = intent.action
  p.until = end
  p.revision++
  push(w, now, 'start', { id: intent.agent, intent: intent.id, action: p.action })
}
function trim(w) {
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
export function due(w) {
  return Math.min(
    w.next,
    w.motion?.end ?? Infinity,
    ...Object.values(w.members).map((p) => p.until || Infinity),
  )
}
export function pulse(w, now, layout) {
  if (now < due(w)) return false
  const s = w.brain
  const day = Math.floor(now / 86400000)
  if (day > w.budgetDay) {
    for (const k of Object.keys(w.prior)) {
      w.prior[k] += s.usage[k]
      s.usage[k] = 0
    }
    w.budgetDay = day
  }
  if (w.motion && now >= w.motion.end) stop(w, now, now - w.motion.end > w.period ? 'stale' : null)
  for (const id of s.ids) {
    const p = member(w, id)
    if (p.until && now >= p.until) {
      if (p.lock) {
        gesture(s, id, 'cancel')
        push(w, now, 'expired', { id })
        w.counts.expired++
      }
      free(p)
    }
  }
  if (now >= w.next) {
    const missed = Math.floor((now - w.next) / w.period)
    if (missed) {
      w.counts.missed += missed
      push(w, now, 'gap', { missed })
    }
    w.next = now + w.period
    if (!w.motion && !s.paused && s.usage.turns < s.limits.turns) {
      const gardening = takeGardenTurn(w, now, householdEvents, (...args) => push(w, ...args))
      if (!gardening) start(w, now, layout)
    }
  }
  trim(w)
  return true
}
export function interact(w, c, now, layout, lockHash) {
  const { id, action, requestId, revision } = c
  const release = ['land', 'cancel'].includes(action)
  const fields = [
    'id',
    'action',
    'requestId',
    'revision',
    ...(release ? ['lease'] : []),
    ...(action === 'land' && c.direction !== undefined ? ['direction'] : []),
  ]
  requireThat(
    Object.keys(c).length === fields.length &&
      fields.every((k) => Object.hasOwn(c, k)) &&
      ['pet', 'carry', 'land', 'cancel'].includes(action) &&
      typeof id === 'string' &&
      w.brain.ids.includes(id) &&
      Number.isSafeInteger(revision) &&
      typeof requestId === 'string' &&
      /^[a-f0-9-]{36}$/i.test(requestId) &&
      (!release || (typeof c.lease === 'string' && /^[a-f0-9]{48}$/.test(c.lease))) &&
      (c.direction === undefined || ['left', 'right', 'stay'].includes(c.direction)),
    '无效互动',
    400,
  )
  const p = member(w, id),
    s = w.brain
  requireThat(!w.recent.includes(requestId) && p.revision === revision, '状态已变化')
  requireThat(p.room !== 'rest' && (!s.paused || release), '伙伴正在休息')
  if (release) {
    requireThat(p.lock && p.lock === lockHash && now < p.until, '占用已失效')
    if (action === 'land') Object.assign(p, layout.land(w.members, id, c.direction ?? 'stay'))
    free(p)
    if (action === 'land') {
      p.action = 'land'
      p.until = now + 900
    }
  } else {
    requireThat(!p.lock && now >= (p.cooldown ?? 0), '伙伴忙碌')
    requireThat(action !== 'carry' || lockHash, '缺少占用凭证')
    if (w.motion && (w.motion.agent === id || w.motion.target === id)) stop(w, now, 'interaction')
    if (action === 'carry') {
      p.lock = lockHash
      delete p.candidate
    } else if (p.candidate && now < p.candidate.expires) {
      // This measures an association with one subsequent touch, not approval.
      const r = settle(s, p.candidate.flight, 'success', 'subsequent_pet', 'attention')
      w.counts.attention++
      push(w, now, 'attention', { id, intent: r.intent, receipt: r.id })
      delete p.candidate
    }
    p.revision++
    p.action = action
    p.until = now + (action === 'carry' ? 15000 : 1900)
    p.cooldown = now + 2500
  }
  gesture(s, id, action)
  w.recent.push(requestId)
  push(w, now, action, { id })
  trim(w)
}
export function projection(w) {
  return {
    version: w.version,
    ...gardenScene(w),
    motion: structuredClone(w.motion),
    members: w.brain.ids.map((id) => {
      const { x, y, room, action, revision, until, lock } = member(w, id)
      return { id, x, y, room, action, revision, until, held: !!lock }
    }),
  }
}
export function maintenance(w, c, now) {
  const { op, id } = c
  requireThat(
    ['manual', 'undo', 'letter', 'send', 'pause', 'resume'].includes(op),
    '不支持的维护操作',
    400,
  )
  if(op==='manual' && (!w.garden?.enabled||!w.garden.eco?.enabled) && String(c.proposal?.context).startsWith('sky-')) throw new WorldError('工坊已关闭')
  if (op === 'manual' && !w.garden?.enabled && String(c.proposal?.context).startsWith('pot-')) throw new WorldError('花盆已关闭')
  if (op === 'pause' && w.motion) stop(w, now, 'pause')
  if (['letter', 'send'].includes(op))
    requireThat(
      w.brain.mail.length + (c.to === '*' ? w.brain.ids.length - 1 : 1) <= 64,
      '待发送队列已满',
    )
  let result
  try {
    result = apply(w.brain, c, false)
  } catch {
    throw new WorldError('维护命令或依据无效', 400)
  }
  push(w, now, 'maintenance', { op, id: typeof id === 'string' && w.brain.ids.includes(id) ? id : null })
  trim(w)
  return result
}
export function report(w, id, n) {
  if (id) {
    requireThat(w.brain.ids.includes(id), '未知伙伴', 404)
    try {
      if (n !== null) return inspect(w.brain, id, Number(n))
      const summary = digest(w.brain, id)
      if (w.garden?.enabled) summary.gardenPolicy = gardenPolicy(w.brain.agents[id])
      return summary
    } catch {
      throw new WorldError('无此记录', 404)
    }
  }
  return {
    version: w.version,
    period: w.period,
    next: w.next,
    paused: w.brain.paused,
    budgetDay: w.budgetDay,
    prior: w.prior,
    usage: w.brain.usage,
    limits: w.brain.limits,
    round: w.brain.round,
    pending: w.brain.mail.length,
    ...gardenScene(w),
    counts: w.counts,
    history: w.history,
  }
}
