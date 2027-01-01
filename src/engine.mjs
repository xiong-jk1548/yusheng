import { mockModel } from './mock.mjs'
import { remoteModel } from './remote.mjs'
import { setTimeout as sleep } from 'node:timers/promises'

const sides = ['L', 'R']
const agents = ['a', 'b']
const opposite = (id) => (id === 'a' ? 'b' : 'a')
const compact = (x) => JSON.parse(JSON.stringify(x))
const finite = (n) => Number.isFinite(n) && n >= 0
const validTopic = (x) =>
  typeof x === 'string' && /^[\p{L}\p{N}_-]{1,48}$/u.test(x) && !Object.hasOwn(Object.prototype, x)
const words = (x, max = 300) => typeof x === 'string' && x.length <= max && x.trim().length > 0
const plastic = (s) => ['C', 'D'].includes(s.mode)
export const resolveModel = (name) => (name.startsWith('remote:') ? remoteModel(name) : mockModel(name))

export function create({
  mode = 'D',
  seed = 42,
  model = 'mock',
  limits = {},
  reflectEvery = 1,
  reminders = true,
} = {}) {
  limits = { calls: 1000, tokens: 100000, cost: 0, ...limits }
  if (
    !['A', 'B', 'C', 'D'].includes(mode) ||
    !Number.isSafeInteger(seed) ||
    !Number.isSafeInteger(reflectEvery) ||
    reflectEvery < 1 ||
    !Object.values(limits).every(finite) ||
    !Number.isSafeInteger(limits.calls) ||
    !Number.isSafeInteger(limits.tokens)
  )
    throw Error('实验参数无效')
  const fresh = () => ({
    model,
    relations: {},
    self: {
      strategy: {},
      focus: 6,
      interests: [],
      preferences: [],
      habits: [],
      ability: 0.5,
      goals: [],
    },
    feedbackCount: 0,
    until: 0,
  })
  return {
    version: 1,
    seed,
    mode,
    time: 0,
    seq: 0,
    paused: false,
    reflectEvery,
    reminders,
    agents: { a: fresh(), b: fresh() },
    limits,
    usage: { calls: 0, tokens: 0, cost: 0 },
    queue: [],
    logs: [],
    messages: [],
    changes: [],
    memories: [],
    summaries: [],
    revisions: [],
  }
}

function record(s, table, agent, data) {
  const row = compact({ ...data, agent, id: ++s.seq, time: s.time })
  s[table].push(row)
  return row
}
export const log = (s, agent, kind, data = {}) => record(s, 'logs', agent, { ...data, kind })
export function pause(s, reason = 'operator') {
  s.paused = true
  log(s, 'lab', 'pause', { reason })
}
export function resume(s) {
  s.paused = false
  log(s, 'lab', 'resume')
}
export function switchModel(s, id, name) {
  if (!agents.includes(id)) throw Error('无此伙伴')
  resolveModel(name)
  log(s, id, 'switch', { before: s.agents[id].model, after: name })
  s.agents[id].model = name
}

function schedule(s, agent, event, delay) {
  const at = Math.max(s.time + delay, s.agents[agent].until)
  const row = compact({ ...event, agent, at, id: ++s.seq })
  s.queue.push(row)
  s.queue.sort((a, b) => a.at - b.at || a.id - b.id)
  return row.id
}

// Only the simulator can assign an answer. No external event may impersonate feedback or a peer.
export function enqueue(s, agent, { type, topic, text, answer, delay = 0, learn = true }) {
  if (
    !agents.includes(agent) ||
    !validTopic(topic) ||
    !words(text) ||
    !['task', 'timer', 'environment', 'goal', 'discuss', 'memory'].includes(type) ||
    !Number.isSafeInteger(delay) ||
    delay < 0 ||
    typeof learn !== 'boolean' ||
    (type === 'task' && !sides.includes(answer))
  )
    throw Error('无效环境事件')
  return schedule(s, agent, { type, topic, text, ...(type === 'task' ? { answer, learn } : {}) }, delay)
}

function memory(s, agent, kind, topic, source, text, value, confidence, links = [], ttl = 86400) {
  if (s.mode === 'A') return
  return record(s, 'memories', agent, {
    kind,
    topic,
    source,
    text,
    value,
    confidence,
    links,
    expires: s.time + ttl,
  })
}

export function hypothesize(s, agent, topic, value, ttl = 86400) {
  if (!agents.includes(agent) || !validTopic(topic) || !sides.includes(value) || !finite(ttl))
    throw Error('无效假设')
  return memory(s, agent, 'hypothesis', topic, 'prior', `尚未验证的猜想 ${value}`, value, 0.3, [], ttl)
}

export function revise(s, agent, id, confidence, reason) {
  const m = s.memories.find((x) => x.id === id && x.agent === agent)
  if (!m || m.kind === 'event' || !finite(confidence) || confidence > 1 || !words(reason))
    throw Error('无法重估')
  return record(s, 'revisions', agent, { target: id, confidence, reason })
}

// Cue overlap + confidence + recency. Only own memories can enter a prompt.
export function recall(s, agent, { topic, text }) {
  if (s.mode === 'A') return []
  const revised = new Map(s.revisions.map((x) => [x.target, x.confidence]))
  const matches = []
  for (const m of s.memories) {
    if (m.agent !== agent || m.expires <= s.time) continue
    const confidence = revised.get(m.id) ?? m.confidence
    const match = topic === m.topic ? 2 : text.includes(m.topic) ? 1 : 0
    if (match && confidence >= 0.2)
      matches.push({
        ...m,
        confidence,
        score: match + confidence + 0.2 / (1 + (s.time - m.time) / 3600),
      })
  }
  return matches.sort((a, b) => b.score - a.score || b.id - a.id).slice(0, s.agents[agent].self.focus)
}

function apply(s, agent, field, after, basis) {
  const self = s.agents[agent].self
  if (JSON.stringify(self[field]) === JSON.stringify(after)) return
  record(s, 'changes', agent, { field, before: self[field], after, basis })
  self[field] = compact(after)
  if (field === 'goals') {
    const cause = s.logs.findLast((l) => l.agent === agent && l.kind === 'decision')
    s.queue = s.queue.filter((q) => q.agent !== agent || !q.selfGoal || after.includes(q.text))
    for (const goal of after)
      if (!s.queue.some((q) => q.agent === agent && q.selfGoal && q.text === goal))
        schedule(
          s,
          agent,
          { type: 'goal', topic: cause?.topic ?? '复核', text: goal, selfGoal: true },
          60,
        )
  }
}
export function undo(s, id) {
  const change = s.changes.find((c) => c.id === id)
  if (!change) throw Error('无此变更')
  const { agent, field, before } = change
  if (JSON.stringify(s.agents[agent].self[field]) !== JSON.stringify(change.after))
    throw Error('先恢复此字段较新的变更')
  apply(s, agent, field, before, [id])
  log(s, agent, 'undo', { target: id })
}

function validate(d, ctx) {
  const { event: e, memories } = ctx
  if (!d || !['act', 'end', 'rest', 'wait'].includes(d.action)) throw Error()
  const active = d.action === 'act'
  if (((active && e.type === 'task') || d.choice !== undefined) && !sides.includes(d.choice))
    throw Error()
  if (active && e.type === 'message' && !['accept', 'reject', 'hold', 'verify'].includes(d.stance))
    throw Error()
  const used = d.used ?? []
  if (!Array.isArray(used) || used.length > 6 || !used.every((id) => memories.some((m) => m.id === id)))
    throw Error()
  if (d.note !== undefined && !words(d.note)) throw Error()
  const clean = { action: d.action, used, note: d.note }
  if (!active) return compact(clean)
  if (e.type === 'task') clean.choice = d.choice
  if (e.type === 'message') clean.stance = d.stance
  if (d.say && ctx.canTalk) {
    const { text, claim, evidence } = d.say
    if (
      !words(text) ||
      !sides.includes(claim) ||
      (evidence != null &&
        !memories.some(
          (m) => m.id === evidence && m.topic === e.topic && m.kind === 'event' && m.value === claim,
        ))
    )
      throw Error()
    clean.say = { text, claim, evidence: evidence ?? null }
  }
  if (ctx.canReflect && d.summary !== undefined) {
    if (!words(d.summary)) throw Error()
    clean.summary = d.summary
  }
  if (d.patch && ctx.self && (ctx.canReflect || ['message', 'goal', 'memory'].includes(e.type))) {
    if (typeof d.patch !== 'object' || Array.isArray(d.patch)) throw Error()
    const patch = {}
    for (const [key, v] of Object.entries(d.patch)) {
      if (key === 'strategy' && v && Object.keys(v).length === 1 && sides.includes(v[e.topic])) {
        patch.strategy = { ...ctx.self.strategy, [e.topic]: v[e.topic] }
      } else if (
        ['interests', 'preferences', 'habits', 'goals'].includes(key) &&
        Array.isArray(v) &&
        v.length <= 8 &&
        v.every((x) => words(x, 80))
      )
        patch[key] = v
      else if (key === 'focus' && Number.isInteger(v) && v >= 1 && v <= 6) patch.focus = v
      else if (key === 'ability' && finite(v) && v <= 1) patch.ability = v
      else throw Error()
    }
    clean.patch = patch
  }
  return compact(clean)
}

function context(s, e) {
  const a = s.agents[e.agent]
  const { answer, learn, agent, id, at, ...event } = e
  return compact({
    event,
    memories: recall(s, agent, e),
    self: plastic(s) ? a.self : null,
    relations: s.mode === 'D' ? a.relations : {},
    canTalk: s.mode === 'D' && !e.reply,
    canReflect: plastic(s) && e.type === 'feedback' && (a.feedbackCount + 1) % s.reflectEvery === 0,
  })
}

function perform(s, e, d, ctx, wake) {
  const { agent, topic, type } = e,
    a = s.agents[agent],
    other = opposite(agent)
  const { say, patch, summary, ...info } = d
  const strategyChange = s.changes.findLast(
    (c) => c.agent === agent && c.field === 'strategy' && c.before[topic] !== c.after[topic],
  )
  const decision = log(s, agent, 'decision', {
    ...info,
    topic,
    wake: wake.id,
    model: a.model,
    strategyChange: strategyChange?.id,
    strategy: a.self.strategy[topic],
    message: e.message,
  })
  const basis = [decision.id, ...d.used]
  if (type === 'message') {
    const hearsay = memory(
      s,
      agent,
      'hearsay',
      topic,
      e.from,
      e.text,
      e.claim,
      e.evidence ? 0.7 : 0.25,
      [e.message],
    )
    a.relations[e.from] = (a.relations[e.from] ?? 0) + 1
    basis.push(hearsay.id)
    if (d.stance)
      memory(
        s,
        agent,
        'judgment',
        topic,
        'self',
        d.stance,
        d.stance === 'accept' ? e.claim : null,
        e.evidence ? 0.7 : 0.3,
        basis,
      )
  }
  if (type === 'environment') memory(s, agent, 'event', topic, 'environment', e.text, null, 1, [wake.id])
  if (type === 'feedback') {
    a.feedbackCount++
    basis.push(e.result)
  }
  if (summary) {
    const row = record(s, 'summaries', agent, { topic, text: summary, links: basis })
    const lesson = memory(
      s,
      agent,
      'lesson',
      topic,
      'self',
      summary,
      patch?.strategy?.[topic] ?? null,
      0.8,
      [row.id, ...basis],
    )
    if (s.reminders)
      schedule(s, agent, { type: 'memory', topic, text: '待检验的经验', cue: lesson.id }, 3600)
    basis.push(row.id)
  }
  for (const [key, v] of Object.entries(patch ?? {})) {
    apply(s, agent, key, v, basis)
  }
  if (say) {
    const msg = record(s, 'messages', agent, {
      to: other,
      topic,
      ...say,
      decision: decision.id,
      replyTo: e.message,
    })
    schedule(
      s,
      other,
      { type: 'message', topic, ...say, from: agent, message: msg.id, reply: type === 'message' },
      1,
    )
  }
  if (type === 'task') {
    const correct = e.answer === d.choice
    const result = log(s, agent, 'result', {
      topic,
      task: e.text,
      choice: d.choice ?? null,
      answer: e.answer,
      correct,
      decision: decision.id,
      learn: e.learn,
    })
    if (e.learn) {
      const observed = memory(
        s,
        agent,
        'event',
        topic,
        'simulator',
        `${e.text} · 实测 ${e.answer}`,
        e.answer,
        1,
        [result.id],
      )
      if (observed) {
        for (const old of ctx.memories)
          if (old.topic === topic && old.kind !== 'event' && old.value && old.value !== e.answer)
            revise(s, agent, old.id, 0.1, `实测反例 #${result.id}`)
        if (plastic(s) && (a.feedbackCount + 1) % s.reflectEvery === 0)
          schedule(
            s,
            agent,
            {
              type: 'feedback',
              topic,
              text: '复核本次结果',
              result: result.id,
              feedback: { choice: d.choice ?? null, correct, answer: e.answer },
            },
            0,
          )
        else a.feedbackCount++
      }
    }
  }
  if (e.selfGoal && ['act', 'end'].includes(d.action) && !patch?.goals)
    apply(
      s,
      agent,
      'goals',
      a.self.goals.filter((x) => x !== e.text),
      basis,
    )
  if (d.action === 'rest') {
    a.until = s.time + 30
    for (const q of s.queue) if (q.agent === agent) q.at = Math.max(q.at, a.until)
    s.queue.sort((x, y) => x.at - y.at || x.id - y.id)
  }
  if (type === 'goal' && ['rest', 'wait'].includes(d.action)) {
    const { id, at, ...retry } = e
    schedule(s, agent, retry, 60)
  }
}

function bill(s, n, tokens, cost) {
  s.usage.calls += n
  s.usage.tokens += tokens
  s.usage.cost = Math.max(0, s.usage.cost + cost)
}
function validUsage(u) {
  return Number.isSafeInteger(u.tokens) && finite(u.tokens) && finite(u.cost)
}

export async function step(s, { resolve = resolveModel, save = () => {} } = {}) {
  if (s.paused || s.pending || !s.queue.length) return false
  const e = s.queue[0],
    { agent } = e
  if (e.cue && !recall({ ...s, time: e.at }, e.agent, e).some((m) => m.id === e.cue)) {
    s.queue.shift()
    s.time = e.at
    log(s, agent, 'expired', { cue: e.cue })
    save(s)
    return true
  }
  const model = resolve(s.agents[agent].model)
  const ctx = context({ ...s, time: e.at }, e)
  const hold = model.reserve(structuredClone(ctx))
  if (!validUsage(hold)) throw Error('预算估计无效')
  if (
    s.usage.calls + 1 > s.limits.calls ||
    s.usage.tokens + hold.tokens > s.limits.tokens ||
    s.usage.cost + hold.cost > s.limits.cost
  ) {
    pause(s, 'budget')
    save(s)
    return false
  }
  s.time = e.at
  s.queue.shift()
  const wake = log(s, agent, 'wake', {
    trigger: e.type,
    topic: e.topic,
    event: e.id,
    text: e.type === 'message' ? undefined : e.text,
    message: e.message,
    cue: e.cue,
    focus: ctx.self?.focus,
    recalled: ctx.memories.map((m) => m.id),
  })
  bill(s, 1, hold.tokens, hold.cost)
  s.pending = { agent, event: e.id, hold: { tokens: hold.tokens, cost: hold.cost } }
  save(s)
  let decision, overrun
  let stage = 'model'
  try {
    const u = await model.decide(structuredClone(ctx))
    stage = 'usage'
    if (!validUsage(u)) throw Error()
    bill(s, 0, u.tokens - hold.tokens, u.cost - hold.cost)
    log(s, agent, 'usage', { tokens: u.tokens, cost: u.cost, model: model.name, wake: wake.id })
    stage = 'decision'
    decision = validate(u.decision, ctx)
    overrun = u.tokens > hold.tokens || u.cost > hold.cost
  } catch {
    // Adapter exceptions and response bodies can include credentials or private text.
    log(s, agent, 'error', {
      event: e.id,
      reason: 'model or decision invalid',
      stage,
      hold: s.pending.hold,
    })
    pause(s, 'model error')
  }
  if (decision) perform(s, e, decision, ctx, wake)
  if (overrun) pause(s, 'reserve exceeded')
  delete s.pending
  save(s)
  return true
}

// speed=0 jumps to each due event. Otherwise one simulated second takes 1/speed seconds.
export async function run(s, steps, { speed = 0, wait = sleep, ...options } = {}) {
  if (!finite(speed) || !Number.isSafeInteger(steps) || steps < 0) throw Error('步数或速度无效')
  for (let n = 0; n < steps && !s.paused && s.queue.length; n++) {
    if (speed && s.queue[0].at > s.time) {
      let ms = (1000 * (s.queue[0].at - s.time)) / speed
      if (!Number.isFinite(ms)) throw Error('速度过低')
      while (ms > 0 && !s.paused) {
        const period = Math.min(ms, 2147483647)
        await wait(period)
        ms -= period
      }
    }
    if (!(await step(s, options))) break
  }
  return s
}
