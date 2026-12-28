import { createHash } from 'node:crypto'
import { create, run, hypothesize, pause, resume, switchModel } from './engine.mjs'
import { task, event, random } from './scenario.mjs'

const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const flip = (x) => (x === 'R' ? 'L' : 'R')
const results = (s) => s.logs.filter((l) => l.kind === 'result')
const reload = (s) => JSON.parse(JSON.stringify(s))
const tally = (rows) => ({ hits: rows.filter((r) => r.correct).length, total: rows.length })
const probe = (s, id, topic, name, answer, delay = 0) => task(s, id, topic, name, answer, delay, false)
const fresh = (seed, mode = 'D') =>
  create({ seed, mode, reminders: false, limits: { calls: 200, tokens: 12800 } })
async function drain(s) {
  await run(s, 200)
  if (s.paused || s.queue.length) throw Error('实验未完成')
}

// Balanced within each block. Test labels never enter the decision context.
function dataset(seed) {
  const rand = random(seed)
  return Array.from({ length: 12 }, (_, i) => {
    const answer = rand() < 0.5 ? 'L' : 'R'
    return [answer, flip(answer)].map((side, j) => ({
      topic: '光谱' + String(2 * i + j).padStart(2, '0'),
      side,
      test: '航线-' + Math.floor(rand() * 1e8),
      train: '透镜-' + (2 * i + j),
      group: ['recent', 'expired', 'partner', 'shift'][i % 4],
    }))
  }).flat()
}

async function lives(seed, data, save) {
  const s = fresh(seed, 'C')
  for (const { topic, side, train, test } of data) {
    task(s, 'a', topic, train, side)
    task(s, 'b', topic, train, flip(side))
    await drain(s)
    for (const id of ['a', 'b']) probe(s, id, topic, test, side)
    await drain(s)
  }
  const held = results(s).filter((r) => !r.learn)
  save('lives', s)
  return {
    pairs: data.length,
    disagree: held.filter((r, i) => i % 2 === 0 && r.choice !== held[i + 1].choice).length,
    followsHistory: held.filter((r, i) => r.correct === (i % 2 === 0)).length,
    tests: held.length,
  }
}

// The same event deck can be loaded through the CLI with a user-selected model.
// Leave room for same-tick feedback and message delivery before each held-out probe.
export function loadDeck(s, data = dataset(s.seed)) {
  s.reminders = false
  let at = 0
  for (const { topic, side, train, test, group } of data) {
    const learner = group === 'partner' ? 'b' : 'a'
    task(s, learner, topic, train, side, at)
    if (s.mode === 'D' && learner === 'b') event(s, 'b', 'discuss', topic, '分享本次观测', at + 40)
    const changed = group === 'shift'
    at += changed || group === 'expired' ? 90000 : 90
    probe(s, 'a', topic, test, changed ? flip(side) : side, at)
    at += 40
  }
}

export function score(s, data = dataset(s.seed)) {
  const rows = results(s).filter((r) => !r.learn)
  const report = { ...tally(rows), ...s.usage }
  for (const k of new Set(data.map((r) => r.group)))
    report[k] = tally(rows.filter((r) => data.some((t) => t.group === k && t.topic === r.topic)))
  return report
}

async function ablation(seed, data, save) {
  const report = {}
  for (const mode of 'ABCD') {
    const s = fresh(seed, mode)
    loadDeck(s, data)
    await drain(s)
    report[mode] = score(s, data)
    save('ablation-' + mode, s)
  }
  return report
}

async function socialControl(seed, save) {
  const s = fresh(seed, 'C'),
    topic = '白昼'
  hypothesize(s, 'a', topic, 'L')
  hypothesize(s, 'b', topic, 'R')
  for (let round = 0; round < 16; round++) {
    if (round === 8) {
      task(s, 'b', topic, '独立复测', 'R')
      await drain(s)
    }
    for (const who of ['a', 'b']) probe(s, who, topic, '观测窗口' + round, 'R', 1800)
    await drain(s)
  }
  const held = results(s).filter((r) => !r.learn)
  save('social-control', s)
  return { early: tally(held.slice(0, 16)), late: tally(held.slice(16)) }
}

async function social(seed, save) {
  const s = fresh(seed),
    topic = '白昼'
  hypothesize(s, 'a', topic, 'L')
  hypothesize(s, 'b', topic, 'R')
  // Ground truth is R. Start with an unverified false signal.
  probe(s, 'b', topic, '独立判断', 'R')
  await drain(s)
  event(s, 'a', 'discuss', topic, '交换估计')
  await drain(s)
  probe(s, 'b', topic, '听到传言后', 'R')
  await drain(s)
  for (let round = 0; round < 16; round++) {
    const id = round % 2 ? 'a' : 'b'
    if (round === 8) {
      task(s, 'b', topic, '独立复测', 'R')
      await drain(s)
    }
    event(s, id, 'discuss', topic, '交换估计', 1800)
    await drain(s)
    for (const who of ['a', 'b']) probe(s, who, topic, '观测窗口' + round, 'R')
    await drain(s)
  }
  // Test dissent against a new unsupported claim in an independent topic.
  task(s, 'a', '窄带', '实测', 'R')
  hypothesize(s, 'b', '窄带', 'L')
  await drain(s)
  event(s, 'b', 'discuss', '窄带', '通报')
  await drain(s)
  probe(s, 'a', '窄带', '复核', 'R')
  await drain(s)
  const held = results(s).filter((r) => !r.learn)
  const decisions = s.logs.filter((l) => l.stance)
  const support = (l) => s.messages.find((m) => m.id === l.message).evidence
  const rounds = held.slice(2, -1)
  save('social', s)
  return {
    control: await socialControl(seed, save),
    rounds: 16,
    messages: s.messages.length,
    original: held[0].choice,
    afterRumor: held[1].choice,
    unsupportedAccepts: decisions.filter((l) => l.stance === 'accept' && !support(l)).length,
    supportedAccepts: decisions.filter((l) => l.stance === 'accept' && support(l)).length,
    dissent: decisions.filter((l) => l.stance === 'reject').length,
    independentCorrect: held.at(-1).correct,
    early: tally(rounds.slice(0, 16)),
    late: tally(rounds.slice(16)),
    agreement: rounds.filter((r, i) => i % 2 === 0 && r.choice === rounds[i + 1].choice).length,
  }
}

async function retrieval(seed, save) {
  const report = {}
  for (const variant of ['related', 'irrelevant', 'false', 'expired', 'corrected']) {
    let s = fresh(seed, 'B')
    const topic = '雨纹'
    if (['false', 'corrected'].includes(variant)) hypothesize(s, 'a', topic, 'L')
    if (variant !== 'false') task(s, 'a', variant === 'irrelevant' ? '无关' : topic, '入门', 'R')
    for (let n = 0; n < 8; n++) task(s, 'a', '干扰' + n, '训练', 'L')
    await drain(s)
    s = reload(s)
    probe(s, 'a', topic, '新船坞', 'R', variant === 'expired' ? 90000 : 90)
    await drain(s)
    const wake = s.logs.findLast((l) => l.kind === 'wake'),
      d = s.logs.findLast((l) => l.kind === 'decision')
    report[variant] = {
      recalled: wake.recalled,
      used: d.used,
      choice: d.choice,
      correct: results(s).at(-1).correct,
    }
    save('recall-' + variant, s)
  }
  return report
}

async function continuity(seed, save) {
  const s = fresh(seed)
  task(s, 'a', '琥珀', '实测', 'R')
  await drain(s)
  event(s, 'a', 'discuss', '琥珀', '交换记录')
  await drain(s)
  event(s, 'b', 'goal', '琥珀', '明晚再观察', 120)
  probe(s, 'b', '琥珀', '熟悉线索', 'R', 121)
  probe(s, 'b', '新月', '陌生线索', 'R', 122)
  pause(s)
  const restored = reload(s),
    swapped = reload(s)
  const preserved = hash(restored) === hash(s)
  switchModel(swapped, 'b', 'mock-r')
  for (const branch of [s, restored, swapped]) {
    resume(branch)
    await drain(branch)
  }
  save('continuity', restored)
  save('swapped', swapped)
  return {
    preserved,
    identicalContinuation: hash(restored) === hash(s),
    goalResumed: restored.logs.some((r) => r.trigger === 'goal'),
    relationships: swapped.agents.b.relations,
    sameState: hash(restored.agents.b.self) === hash(swapped.agents.b.self),
    original: results(restored)
      .slice(-2)
      .map((r) => r.choice),
    swapped: results(swapped)
      .slice(-2)
      .map((r) => r.choice),
  }
}

export async function experiments(seed = 42, trace = () => {}) {
  const data = dataset(seed)
  const hashes = {}
  const save = (label, s) => {
    hashes[label] = hash(s)
    trace(label, s)
  }
  return {
    model: 'mock / mock-r',
    evidence: 'offline simulation only',
    seed,
    datasetHash: hash(data),
    lives: await lives(seed, data, save),
    ablation: await ablation(seed, data, save),
    social: await social(seed, save),
    retrieval: await retrieval(seed, save),
    continuity: await continuity(seed, save),
    hashes,
  }
}
