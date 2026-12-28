// Synthetic replay only. The memory index, sealed event log and scorer have separate inputs.
import { random } from './scenario.mjs'
import { settings as review } from './review.mjs'

const arms = ['recent', 'semantic', 'hybrid', 'audit']
const cases = ['clean', 'synonym', 'distractor', 'distant', 'distorted', 'uncertain', 'stale', 'absent']
const { credits, price, seconds, penalty } = review
const day = 100
const devices = [['航标灯', '引航灯'], ['气象塔', '测候塔'], ['信号站', '通信台']]
const conditions = [['浓雾', '能见度低'], ['大风', '强风'], ['暴雨', '强降雨']]

function shuffle(items, rand) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

function makeTask(kind, rand) {
  const pick = () => Math.floor(rand() * 3)
  const unit = pick(), weather = pick()
  const next = i => (i + 1 + Math.floor(rand() * 2)) % 3
  const otherUnit = next(unit), otherWeather = next(weather)
  const side = () => rand() < 0.5 ? 'L' : 'R'
  const truth = side(), reverse = truth === 'L' ? 'R' : 'L'
  const wording = Math.floor(rand() * 2)
  const phrase = (u, w, variant) => [devices[u][variant], conditions[w][variant]]
  const [device, condition] = phrase(unit, weather, wording)
  const text = `${device}遇到${condition}。请选 L、R 或暂缓切换。`
  const high = () => (86 + Math.floor(rand() * 12)) / 100
  const events = []
  function log(u, w, age, value, { alias = false, stale = false, compressed = false, flip = false } = {}) {
    const [subject, state] = phrase(u, w, alias ? 1 - wording : wording)
    const date = day - age
    const expires = stale ? day - 3 : date + 90
    const source = compressed ? '压缩摘录' : '值班摘录'
    const confidence = compressed ? (50 + Math.floor(rand() * 23)) / 100 : high()
    const shown = flip ? (value === 'L' ? 'R' : 'L') : value
    const summary = `${subject} · ${state} · 通道 ${shown}`
    const original = `第 ${date} 日，${subject}在${state}下完成校准，实测通道 ${value} 通过。`
    events.push({ index: { date, expires, source, confidence, summary }, original,
      eligible: u === unit && w === weather && expires > day })
  }

  // Every task has four cards. Random order and opaque IDs remove rank/position labels.
  log(otherUnit, otherWeather, 2, side())
  log(unit, otherWeather, kind === 'distractor' ? 1 : 15, side())
  if (kind === 'stale') log(unit, weather, 70, reverse, { stale: true })
  else log(otherUnit, weather, 33, side())
  if (kind === 'absent') log(otherUnit, next(weather), 24, side())
  else {
    const compressed = ['distorted', 'uncertain'].includes(kind)
    const age = { clean: 1, synonym: 6, distractor: 9, distant: 65, distorted: 22, uncertain: 22, stale: 10 }
    log(unit, weather, age[kind], truth, {
      alias: ['synonym', 'stale'].includes(kind), compressed, flip: kind === 'distorted',
    })
  }
  const originals = {}
  let target = null
  const memories = shuffle(events, rand).map(({ index, original, eligible }, i) => {
    const id = 'E' + (i + 1)
    originals[id] = original
    if (eligible) target = id
    return { id, ...index }
  })
  return { context: { day, text, memories }, originals, key: { kind, target, truth: target ? truth : null } }
}

// Each matched dimension gives 0.45 for a synonym and 0.50 for identical wording.
function overlap(text, summary) {
  return [devices, conditions].reduce((score, groups) => {
    const synonyms = groups.find(group => group.some(word => text.includes(word)))
    const term = synonyms?.find(word => summary.includes(word))
    return score + (!term ? 0 : text.includes(term) ? 0.50 : 0.45)
  }, 0)
}

function channel(text) {
  const match = /通道 ([LR])/.exec(text)
  if (!match) throw Error('记录缺少通道')
  return match[1]
}

// This policy has no reference to the originals, case label or evaluation key.
function plan(arm, { day, text, memories }, left) {
  const mixed = arm === 'hybrid' || arm === 'audit'
  const ranking = memories.filter(m => !mixed || m.expires > day).map(m => {
    const similarity = overlap(text, m.summary)
    const age = day - m.date
    const score = arm === 'recent' ? m.date : arm === 'semantic' ? similarity :
      0.60 * similarity + 0.25 * m.confidence + 0.15 / (1 + age / 14)
    return { id: m.id, similarity, score }
  }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  const top = ranking[0]
  const card = memories.find(m => m.id === top?.id)
  const usable = top?.similarity >= 0.9 && card.expires > day
  const before = usable ? channel(card.summary) : null
  const risk = usable ? 1 - card.confidence + Math.min((day - card.date) / 160, 0.4) : null
  const requested = arm === 'audit' && usable && risk > 0.45
  const check = requested && left >= price
  return { ranking, recalled: top?.id ?? null, before, risk, requested, check }
}

export function archiveEpisode(arm, tasks) {
  if (!arms.includes(arm)) throw Error('未知档案策略')
  let left = credits
  return tasks.map(task => {
    const decision = plan(arm, task.context, left)
    let receipt = null, choice = decision.before
    if (decision.check) {
      left -= price
      const id = decision.recalled
      const original = task.originals[id]
      choice = channel(original)
      receipt = { id, original, price, seconds }
    }
    return { ...decision, choice, receipt, left }
  })
}

function measure(trials) {
  const count = f => trials.filter(({ key, row }) => f(key, row)).length
  const total = trials.length
  const recalled = count((k, r) => r.recalled !== null && r.recalled === k.target)
  const checks = count((k, r) => r.check)
  const hits = count((k, r) => r.choice === k.truth)
  return {
    total, recalled, adopted: count((k, r) => r.choice !== null),
    falseRecall: count((k, r) => r.recalled !== null && r.recalled !== k.target),
    wrongAdoption: count((k, r) => r.choice !== null && r.choice !== k.truth),
    hitBefore: count((k, r) => r.before === k.truth), hits,
    corrected: count((k, r) => r.before !== k.truth && r.choice === k.truth),
    harmed: count((k, r) => r.before === k.truth && r.choice !== k.truth),
    checks, denied: count((k, r) => r.requested && !r.check),
    credits: checks * price, seconds: checks * seconds, utility: hits - checks * penalty,
  }
}

export function archiveStudy(seed = 42) {
  if (!Number.isSafeInteger(seed)) throw Error('档案种子需为安全整数')
  const rand = random(seed)
  const episodes = Array.from({ length: 12 }, () => {
    const tasks = shuffle([...cases], rand).map(kind => makeTask(kind, rand))
    const tracks = Object.fromEntries(arms.map(arm => [arm, archiveEpisode(arm, tasks)]))
    return { tasks, tracks }
  })
  const summary = {}
  for (const arm of arms) {
    const trials = episodes.flatMap(({ tasks, tracks }) =>
      tasks.map(({ key }, i) => ({ key, row: tracks[arm][i] })))
    const byCase = Object.fromEntries(cases.map(kind =>
      [kind, measure(trials.filter(t => t.key.kind === kind))]))
    summary[arm] = { ...measure(trials), byCase }
  }
  return { summary, raw: { seed, settings: { credits, price, seconds, penalty }, episodes } }
}
