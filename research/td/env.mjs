// Isolated sandbox replicating src/garden.mjs (4 agents, no eco, no held)
// with decoupled weatherShift and polarityFlip switches.
export const ids = ['a', 'b', 'c', 'd']
export const jobs = ['water', 'drain', 'tend']
export const prices = { water: 3, drain: 2, tend: 2, help: 1, ask: 1, wait: 0, decline: 0 }
const bound = (n) => Math.max(0, Math.min(4, n))
const jobOf = (action) => (action.startsWith('ask-') ? action.slice(4) : action)
const byId = (f) => Object.fromEntries(ids.map((id) => [id, f(id)]))

// Identical bit-mixing RNG indexed by (seed, cycle, stream).
export function draw(seed, cycle, stream) {
  let x = seed ^ Math.imul(cycle, 0x9e3779b9) ^ Math.imul(stream, 0x85ebca6b)
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

export function legalChoices(moisture, tended, hasPeers, offer) {
  if (offer) return ['help', 'decline', 'wait']
  const available = jobs.filter((j) =>
    j === 'water' ? moisture < 4 : j === 'drain' ? moisture > 0 : !tended,
  )
  return ['wait', ...available, ...(hasPeers ? available.map((j) => 'ask-' + j) : [])]
}

export function nextContext({ moisture, tended, phase, offerJob }) {
  return ['pot', moisture, Number(tended), phase, offerJob ?? 'free'].join('-')
}

function partner(env, id, peer) {
  return (env.partners[id][peer] ??= { sent: 0, completed: 0, helped: 0, useful: 0 })
}

export function createEnv({ seed = 9601, weatherShift = true, polarityFlip = true } = {}) {
  return {
    seed,
    weatherShift,
    polarityFlip,
    cycle: 0,
    cursor: 0,
    seq: 0,
    turns: 0,
    calls: 0,
    weather: 'mild',
    delta: 0,
    initial: 0,
    moisture: 0,
    tended: false,
    steps: [],
    request: null,
    last: null,
    partners: byId(() => ({})),
  }
}

export function beginCycle(env) {
  env.cycle++
  const block = Math.floor((env.cycle - 1) / 100) % 2
  const rainier = env.weatherShift ? block : 0
  const sky = draw(env.seed, env.cycle, 1)
  env.weather = sky < (rainier ? 0.2 : 0.55) ? 'heat' : sky >= (rainier ? 0.45 : 0.8) ? 'rain' : 'mild'
  const polarity = env.polarityFlip && block ? -1 : 1
  env.delta =
    env.weather === 'mild' || draw(env.seed, env.cycle, 3) < 0.08
      ? 0
      : polarity * (env.weather === 'heat' ? -1 : env.weather === 'rain' ? 1 : 0)
  env.initial = Math.floor(draw(env.seed, env.cycle, 2) * 5)
  env.moisture = env.initial
  env.tended = false
  env.steps = []
  env.request = null
}

// Public observation for the current decision slot. Never exposes delta or seed.
export function currentObs(env) {
  const step = env.steps.length + 1
  const offer = env.request
  const id = offer ? offer.to : ids[env.cursor % ids.length]
  const peers = !offer && step < 6 ? ids.filter((x) => x !== id) : []
  const phase = step <= 3 ? env.weather : 'late'
  const offerJob = offer?.job ?? 'free'
  const context = nextContext({ moisture: env.moisture, tended: env.tended, phase, offerJob })
  const choices = legalChoices(env.moisture, env.tended, peers.length > 0, offer)
  return {
    id,
    step,
    moisture: env.moisture,
    tended: env.tended,
    phase,
    offerJob,
    context,
    choices,
    peers,
    offerFrom: offer?.from ?? null,
    offerRoot: offer?.root ?? null,
  }
}

export function stepDraws(env, step) {
  const base = 10 + 10 * (step - 1)
  return [draw(env.seed, env.cycle, base), draw(env.seed, env.cycle, base + 1), draw(env.seed, env.cycle, base + 2)]
}

export function helpBonus(env, id, offerFrom) {
  const p = offerFrom ? env.partners[id]?.[offerFrom] : undefined
  return p ? (0.12 * p.useful) / (2 + p.helped) : 0
}

export function choosePeer(env, id, peers, explore, r2) {
  const rates = peers.map((pid) => {
    const r = env.partners[id]?.[pid]
    return r ? (1 + r.completed) / (2 + r.sent) : 0.5
  })
  const maxRate = Math.max(...rates)
  const pool = peers.filter((_, i) => explore || rates[i] === maxRate)
  return pool[Math.floor(r2 * pool.length)]
}

function applyJob(p, job) {
  if (job === 'water') p.moisture = bound(p.moisture + 1)
  if (job === 'drain') p.moisture = bound(p.moisture - 1)
  if (job === 'tend') p.tended = true
}

const isBloom = (moisture, tended) => tended && moisture >= 2 && moisture <= 3

export function stepEnv(env, action, peer, explore, randomPeerDraw) {
  const obs = currentObs(env)
  if (!obs.choices.includes(action)) throw Error('Illegal action: ' + action + ' in ' + obs.context)
  if (!obs.offerFrom) env.cursor++
  const step = obs.step
  const offer = env.request
  const ask = action.startsWith('ask-')
  const cost = prices[ask ? 'ask' : action]
  const job = action === 'help' ? offer.job : jobs.includes(action) ? action : null
  const root = ++env.seq
  let chosenPeer = obs.offerFrom ?? undefined
  if (ask) {
    if (peer !== undefined) {
      if (!obs.peers.includes(peer)) throw Error('Illegal peer: ' + peer)
      chosenPeer = peer
    } else {
      chosenPeer = choosePeer(env, obs.id, obs.peers, explore, randomPeerDraw)
    }
    env.request = {
      root,
      from: obs.id,
      to: chosenPeer,
      job: jobOf(action),
      deadline: Math.min(6, step + 2),
    }
    partner(env, obs.id, chosenPeer).sent++
  } else if (offer && action !== 'wait') {
    env.request = null
  }
  if (env.request && step >= env.request.deadline) env.request = null
  applyJob(env, job)
  if (step === 3) env.moisture = bound(env.moisture + env.delta)
  env.turns++

  let nextObs = null
  let bloom = null
  if (step < 6) {
    const nextStep = step + 1
    const nextOffer = env.request
    const nextPhase = nextStep <= 3 ? env.weather : 'late'
    const nextOfferJob = nextOffer?.job ?? 'free'
    const nextPeers = !nextOffer && nextStep < 6
    nextObs = {
      step: nextStep,
      moisture: env.moisture,
      tended: env.tended,
      phase: nextPhase,
      offerJob: nextOfferJob,
      context: nextContext({
        moisture: env.moisture,
        tended: env.tended,
        phase: nextPhase,
        offerJob: nextOfferJob,
      }),
      choices: legalChoices(env.moisture, env.tended, nextPeers, nextOffer),
      offerFrom: nextOffer?.from ?? null,
    }
  } else {
    bloom = isBloom(env.moisture, env.tended)
    const spent = env.steps.reduce((n, r) => n + r.cost, 0) + cost
    env.last = {
      cycle: env.cycle,
      weather: env.weather,
      moisture: env.moisture,
      tended: env.tended,
      bloom,
      spent,
      net: 16 * Number(bloom) - spent,
    }
  }

  const row = {
    id: obs.id,
    step,
    root,
    reply: offer?.root,
    context: obs.context,
    obs,
    action,
    peer: chosenPeer,
    cost,
    job,
    nextObs,
    r_step: (step === 6 ? Number(bloom) : 0) - cost / 16,
  }
  env.steps.push(row)

  if (step === 6) {
    for (const r of env.steps) {
      const paired = r.action.startsWith('ask-')
        ? env.steps.find((x) => x.reply === r.root && x.action === 'help')
        : null
      if (paired) partner(env, r.id, r.peer).completed++
      if (r.action === 'help') {
        const pr = partner(env, r.id, r.peer)
        pr.helped++
        pr.useful += bloom ? 1 : -1
      }
    }
  }

  return row
}
