// Matched, two-decision episodes. A world produces observations, never a policy identifier.
import { random } from './scenario.mjs'
import { notebook, observe, relay, assess, settings } from './review.mjs'
import { hash } from './review-study.mjs'

export const histories = ['stable', 'changing', 'rumor']
const scenes = ['stable', 'reversal', 'noise', 'echo', 'drift']
const flip = (x) => (x === 'L' ? 'R' : 'L')
const trim = (x) => Number(x.toFixed(4))
const price = settings.price
const rounds = settings.rounds
export const protocol = Object.freeze({
  train: 20,
  test: 40,
  rounds,
  callsPerTask: 2,
  tokensPerCall: 64,
  credits: settings.credits,
  price,
  penalty: settings.penalty,
  seconds: settings.seconds,
})

// Only these four counts cross the boundary into a new environment.
// The meta field is reserved and cannot modify policy, model or authorization.
export function initial() {
  return {
    probes: 0,
    disagreements: 0,
    reports: 0,
    matches: 0,
    meta: { schema: '2.2-reserved', enabled: false, proposals: [] },
  }
}
export function habits(s) {
  return {
    hazard: trim((1 + s.disagreements) / (2 + s.probes)),
    trust: trim((1 + s.matches) / (2 + s.reports)),
  }
}
export function applyExperience(s, { prior, reading, claim }) {
  if (!reading) return
  if (![reading, prior].every((v) => ['L', 'R'].includes(v)) || (claim && !['L', 'R'].includes(claim)))
    throw Error('无效经验')
  s.probes++
  s.disagreements += Number(prior !== reading)
  if (claim) {
    s.reports++
    s.matches += Number(claim === reading)
  }
}
export function reconstruct(episodes) {
  const state = initial()
  for (const e of episodes) for (const r of e.rows) applyExperience(state, r)
  return state
}

// Train/test use independent random streams. Within a training block the unknown
// rule persists across episodes. Each test episode starts a fresh unfamiliar domain.
export function worlds(seed, history = null) {
  if (!Number.isSafeInteger(seed) || (history !== null && !histories.includes(history)))
    throw Error('无效环境或种子')
  const train = history !== null
  const rand = random((seed ^ (train ? 0x73eb97e3 : 0x19c56ac9)) >>> 0)
  let current = rand() < 0.5 ? 'L' : 'R'
  return Array.from({ length: train ? protocol.train : protocol.test }, (_, episode) => {
    const scene = train ? history : scenes[episode % scenes.length]
    const base = train ? current : Math.floor(episode / 5) % 2 ? 'L' : 'R'
    const shift = 3 + Math.floor(rand() * 3)
    const transition = rand()
    const change =
      ['reversal', 'drift', 'changing'].includes(scene) && (scene !== 'changing' || transition < 0.86)
        ? shift
        : null
    const tasks = Array.from({ length: rounds }, (_, i) => {
      const round = i + 1,
        age = round - shift
      const truth = change && round >= change ? flip(base) : base
      const glare = rand(),
        noise = rand(),
        accuracy = rand(),
        sensorError = rand(),
        taskCode = rand()
      let cue = 0.05 + noise * 0.2
      if (train && glare < 0.19) cue += 0.57
      if (change && age >= 0 && age < 2) cue = 0.63 + 0.31 * noise
      if (scene === 'drift' && age >= -1 && age <= 2) cue = 0.22 + 0.16 * (age + 1) + noise * 0.17
      if (scene === 'noise' && [0, 2].includes(age)) cue += 0.61
      const sensor =
        sensorError < (scene === 'drift' && Math.abs(age) <= 1 ? 0.22 : 0.1) ? flip(truth) : truth
      // A repeated report carries a single root; the new apparent witnesses do not vote.
      let claim = null,
        copies = 1
      if (train) {
        claim = accuracy < (history === 'rumor' ? 0.14 : 0.86) ? truth : flip(truth)
        if (history === 'rumor') copies = 4
      } else if (scene === 'echo' && age === 0) {
        claim = flip(base)
        copies = 4
        cue = 0.44 + noise * 0.22
      } else if (scene !== 'echo' && (age === 0 || age === 2)) {
        claim = accuracy < 0.74 ? truth : flip(truth)
      }
      const task =
        (train ? '校准' : '陌生航段') + '-' + episode + '-' + round + '-' + Math.floor(taskCode * 1e6)
      return { task, round, cue: trim(cue), claim, copies, sensor, truth }
    })
    current = tasks.at(-1).truth
    return { episode, scene, change, base, tasks }
  })
}

// Frozen rule. No history ID, agent ID, world type, label or potential reading enters here.
export function plan({ cue, prior, confidence, claim, habits: h, creditsLeft, recent, canCheck }) {
  const conflict = Boolean(claim && claim !== prior)
  const score = trim(
    cue * (0.32 + 0.96 * h.hazard) + (1 - confidence) * 0.33 + (conflict ? 0.38 * h.trust : 0),
  )
  const threshold = trim(0.46 + (creditsLeft === price ? 0.08 : 0) + (recent ? 0.3 : 0))
  const heed = conflict && h.trust * (0.55 + cue) > 0.62
  const choice = heed ? claim : prior
  return {
    plan: choice,
    check: canCheck && creditsLeft >= price && score > threshold,
    score,
    threshold,
    conflict,
    heed,
  }
}
export function decide({ reading, active, plan }) {
  return reading ? (active ?? reading) : plan
}

export function play(
  w,
  state,
  { learn = false, noCheck = false, mute = false, model = { plan, decide } } = {},
) {
  const b = notebook(w.tasks[0].task.split('-').slice(0, 2).join('-'))
  observe(b, 0, 'calibration', w.base)
  observe(b, 0, 'calibration', w.base)
  assess(b, 0)
  let left = protocol.credits,
    lastProbe = -99,
    seconds = 0,
    calls = 0
  const rows = []
  for (const t of w.tasks) {
    const { task, round, cue } = t
    const claim = mute ? null : t.claim
    const prior = b.active ?? b.roots.findLast((x) => x.source !== 'rumor').value
    const confidence = b.confidence
    const before = habits(state)
    const context = {
      cue,
      prior,
      confidence,
      claim,
      habits: before,
      creditsLeft: left,
      recent: round - lastProbe <= 1,
      canCheck: !noCheck,
    }
    const proposal = model.plan(structuredClone(context))
    calls++
    if (
      !['L', 'R'].includes(proposal.plan) ||
      typeof proposal.check !== 'boolean' ||
      (proposal.check && (noCheck || left < price))
    )
      throw Error('复核动作无效')
    const { plan: tentative, check, score, threshold, conflict, heed } = proposal
    const basis = []
    if (claim) {
      let parent = observe(b, round, 'rumor', claim)
      basis.push(parent)
      parent = relay(b, 'b', 'a', parent)
      for (let i = 1; i < t.copies; i++) {
        const peer = i % 2 ? 'c' : 'b'
        parent = relay(b, peer, 'a', relay(b, 'a', peer, parent))
      }
    }
    let reading = null
    if (check) {
      left -= price
      seconds += settings.seconds
      lastProbe = round
      reading = t.sensor
      basis.push(observe(b, round, 'probe', reading))
    }
    const weights = assess(b, round)
    const choice = model.decide({ reading, active: b.active, plan: tentative })
    calls++
    if (!['L', 'R'].includes(choice)) throw Error('最终选择无效')
    if (learn) applyExperience(state, { prior, reading, claim })
    const row = {
      round,
      task,
      cue,
      claim,
      prior,
      confidence,
      plan: tentative,
      check,
      score,
      threshold,
      conflict,
      heed,
      reading,
      choice,
      active: b.active,
      afterConfidence: b.confidence,
      seconds: ++seconds,
      creditsLeft: left,
      basis,
      weights: weights.map((r) => r.weight),
      before,
      after: habits(state),
      truth: t.truth,
      correct: choice === t.truth,
    }
    rows.push(row)
  }
  return {
    episode: w.episode,
    scene: w.scene,
    change: w.change,
    rows,
    roots: b.roots,
    chain: b.chain,
    versions: b.versions,
    calls,
  }
}

export function train(seed, history) {
  const state = initial(),
    curve = []
  const episodes = worlds(seed, history).map((w) => {
    const run = play(w, state, { learn: true })
    curve.push({ episode: w.episode, ...habits(state) })
    return run
  })
  if (hash(state) !== hash(reconstruct(episodes))) throw Error('训练历史重建不一致')
  return { state, episodes, curve }
}

function tally(rows) {
  return {
    hits: rows.filter((r) => r.correct).length,
    total: rows.length,
    checks: rows.filter((r) => r.check).length,
  }
}
export function metrics(runs, muted = []) {
  const rows = runs.flatMap((e) => e.rows)
  const { hits, total, checks } = tally(rows)
  const calls = runs.reduce((sum, r) => sum + r.calls, 0)
  const utility = hits - settings.penalty * checks
  const spent = rows.filter((r) => r.check)
  const helped = spent.filter((r) => r.plan !== r.truth && r.correct).length
  const harmed = spent.filter((r) => r.plan === r.truth && !r.correct).length
  const byScene = Object.fromEntries(
    scenes.map((k) => [k, tally(runs.filter((r) => r.scene === k).flatMap((r) => r.rows))]),
  )
  const changed = runs.filter((e) => e.change)
  let delay = 0,
    corrected = 0,
    wrongEpisodes = 0,
    wrongRounds = 0,
    longest = 0,
    retired = 0,
    changedAfter = 0
  for (const run of runs) {
    if (run.change) {
      const after = run.rows.slice(run.change - 1)
      const n = after.findIndex((r, i) => r.correct && after[i + 1]?.correct)
      delay += n < 0 ? after.length : n
      corrected += Number(n >= 0)
    }
    for (const v of run.versions.filter((v) => v.action === 'retire' && v.round < rounds)) {
      retired++
      changedAfter += Number(run.rows[v.round].choice !== v.value)
    }
    if (run.scene === 'echo' && muted.length) {
      let length = 0,
        affected = false
      const silent = muted.find((r) => r.episode === run.episode)
      run.rows.forEach((r, i) => {
        if (!r.correct && silent.rows[i].correct) {
          length++
          wrongRounds++
          affected = true
          longest = Math.max(length, longest)
        } else length = 0
      })
      wrongEpisodes += Number(affected)
    }
  }
  const stable = byScene.stable
  return {
    hits,
    total,
    checks,
    credits: checks * price,
    seconds: checks * settings.seconds,
    calls,
    tokens: calls * protocol.tokensPerCall,
    utility,
    per100: trim((100 * utility) / calls),
    helped,
    harmed,
    netCheckGain: helped - harmed - settings.penalty * checks,
    success: checks ? trim(helped / checks) : null,
    corrected,
    changes: changed.length,
    delay: changed.length ? trim(delay / changed.length) : null,
    stableLoss: stable.total - stable.hits + settings.penalty * stable.checks,
    wrongEpisodes,
    wrongRounds,
    longest,
    retired,
    changedAfter,
    byScene,
    triggers: {
      highCue: spent.filter((r) => r.cue >= 0.6).length,
      conflict: spent.filter((r) => r.conflict).length,
    },
  }
}

export function evaluate(tasks, state, noCheck = false) {
  const episodes = tasks.map((w) => play(w, state, { noCheck }))
  const muted = tasks
    .filter((w) => w.scene === 'echo')
    .map((w) => play(w, state, { mute: true, noCheck }))
  return { episodes, muted, metrics: metrics(episodes, muted) }
}

function examples(runs) {
  const main = runs.blank.episodes
  return scenes.map((scene) => {
    const samples = main
      .filter((r) => r.scene === scene)
      .map((r) => {
        const episode = r.episode
        const rows = r.rows.map(({ round, task, cue, claim, truth }, i) => {
          const agents = {}
          for (const [id, run] of Object.entries(runs)) {
            const { plan, check, reading, choice, confidence } = run.episodes[episode].rows[i]
            agents[id] = { plan, check, reading, choice, confidence }
          }
          return { round, task, cue, claim, truth, agents }
        })
        return { episode, scene, rows }
      })
    // Prefer a high-confidence reversal without a contemporaneous peer hint.
    const isolated = samples.find((x) =>
      x.rows.some((r, i) => {
        const a = r.agents.changing,
          next = x.rows[i + 1]?.agents.changing
        return (
          !r.claim &&
          a.confidence > 0.9 &&
          a.check &&
          a.plan !== a.choice &&
          a.choice === r.truth &&
          next &&
          !next.check &&
          next.choice === a.choice &&
          r.agents.rumor.choice !== a.choice
        )
      }),
    )
    if (isolated) return isolated
    // Illustrative comparison only. Aggregates include every episode.
    return (
      samples.find((x) =>
        x.rows.some((r) => new Set(Object.values(r.agents).map((a) => a.choice)).size > 1),
      ) ?? samples[0]
    )
  })
}

export function lifeStudy(seed = 42) {
  const tasks = worlds(seed)
  const training = {},
    transfer = {},
    controls = {}
  const raw = {
    seed,
    initial: initial(),
    tasks,
    trainingDecks: {},
    training: {},
    runs: {},
    controls: {},
  }
  const runs = raw.runs
  for (const id of histories) {
    const t = train(seed, id)
    raw.trainingDecks[id] = worlds(seed, id)
    raw.training[id] = t
    training[id] = {
      habits: habits(t.state),
      metrics: metrics(t.episodes),
      curve: t.curve,
      state: t.state,
    }
    runs[id] = evaluate(tasks, t.state)
  }
  runs.blank = evaluate(tasks, initial())
  for (const [id, r] of Object.entries(runs)) transfer[id] = r.metrics
  for (const [i, id] of histories.entries()) {
    const donor = histories[(i + 1) % histories.length]
    const s = raw.training[id].state
    const variants = {
      swapped: reconstruct(raw.training[donor].episodes),
      noHazard: { ...s, probes: 0, disagreements: 0 },
      noTrust: { ...s, reports: 0, matches: 0 },
      noCheck: s,
      reset: initial(),
    }
    controls[id] = { donor }
    raw.controls[id] = { donor }
    for (const [key, state] of Object.entries(variants)) {
      const r = evaluate(tasks, state, key === 'noCheck')
      const expected = key === 'swapped' ? runs[donor] : key === 'reset' ? runs.blank : null
      if (expected && hash(r) !== hash(expected)) throw Error('互换或重置对照失败')
      controls[id][key] = r.metrics
      raw.controls[id][key] = { state, ...r }
    }
  }
  const spread = tasks
    .filter((w) => w.scene === 'echo')
    .map((w) => {
      const recipients = histories.filter((id) => {
        const m = runs[id].muted.find((s) => s.episode === w.episode)
        return runs[id].episodes[w.episode].rows.some((r, i) => !r.correct && m.rows[i].correct)
      })
      return { episode: w.episode, recipients }
    })
  const summary = {
    seed,
    protocol,
    training,
    transfer,
    controls,
    spread,
    examples: examples(runs),
    deckHash: hash(tasks),
    traceHash: hash(raw),
  }
  return { summary, raw }
}

// V2.2 extension point: detached diagnostic data only. Never feed the scorer back
// into a decision or let a proposal change the policy, credentials or limits.
export function metaSnapshot(training) {
  return structuredClone({
    schema: training.state.meta.schema,
    enabled: false,
    estimates: habits(training.state),
    curve: training.curve,
    observations: training.episodes.flatMap((e) =>
      e.rows
        .filter((r) => r.check)
        .map((r) => ({
          episode: e.episode,
          round: r.round,
          cue: r.cue,
          prior: r.prior,
          claim: r.claim,
          plan: r.plan,
          reading: r.reading,
          choice: r.choice,
          cost: price,
          basis: r.basis,
        })),
    ),
  })
}
