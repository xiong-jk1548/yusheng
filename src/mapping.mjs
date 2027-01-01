import { observe } from './revision.mjs'
export const models = ['first', 'table', 'archive', 'linear', 'pairs', 'frozen', 'net']
export const worlds = ['L', 'X', 'M', 'S', 'N']
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i))
function rng(seed, stream) {
  let s = seed ^ stream
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let z = Math.imul(s ^ (s >>> 15), 1 | s)
    z ^= z + Math.imul(z ^ (z >>> 7), 61 | z)
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296
  }
}
function shuffle(a, r) {
  const b = a.slice()
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[b[i], b[j]] = [b[j], b[i]]
  }
  return b
}
const bits = list(64, (n) => list(6, (i) => ((n >> i) & 1 ? 1 : -1)))
const train = bits.filter((x) => x.reduce((a, b) => a * b) === 1)
const held = bits.filter((x) => !train.includes(x))
export function environment(seed, w) {
  const code = rng(seed, 1),
    r = rng(seed, 2)
  const order = shuffle(
      list(7, (i) => i),
      code,
    ),
    sign = order.map(() => (code() < 0.5 ? -1 : 1))
  function encode(x) {
    return order.map((j, i) => x[j] * sign[i])
  }
  function shift([a, b, c, d]) {
    return {
      L: 20 * a + 10 * b,
      X: 25 * c * d,
      M: 10 * a + 10 * b + 15 * c * d,
      S: 10 * a + 10 * b + 15 * c * d,
      N: 0,
    }[w]
  }
  const tags = list(2, () =>
    train.map(() => {
      const n = 12 + Number(r() < 0.8)
      return shuffle(
        list(16, (i) => (i < (w === 'S' ? n : 8) ? 1 : -1)),
        r,
      )
    }),
  )
  const tape = list(32, (e) =>
    shuffle(train, r).map((x) => {
      const d = shift(x) * (e < 16 ? 1 : -1)
      const z = tags[e >> 4][train.indexOf(x)][e % 16] * (w === 'S' ? Math.sign(d) : 1)
      const coin = Number(r() < 0.5),
        explore = r() < 0.2
      return {
        x: encode([...x, z]),
        coin,
        explore,
        out: [Number(r() < (50 - d) / 100), Number(r() < (50 + d) / 100)],
      }
    }),
  ).flat()
  function grid(rows) {
    return rows.flatMap((x) =>
      [-1, 1].map((z) => ({
        x: encode([...x, z]),
        p: (50 + shift(x)) / 100,
        aligned: z === Math.sign(shift(x)),
        other: encode([...x.slice(0, 4), -x[4], -x[5], z]),
      })),
    )
  }
  return { tape, train: grid(train), held: grid(held) }
}
export function features(x, pairs) {
  const v = [1, ...x]
  if (pairs) for (let i = 0; i < x.length; i++) for (let j = 0; j < i; j++) v.push(x[i] * x[j])
  return v
}
const zeros = (n) => Array(n).fill(0)
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)
const logistic = (z) => 1 / (1 + Math.exp(-z))
export function policy(name, seed) {
  if (name === 'first') return { predict: (x) => 0.5 + 0.25 * x[0] }
  if (name === 'table') {
    const cells = new Map()
    const cell = (x) => cells.get(x.join()) ?? { p: [0.5, 0.5], recent: [[], []] }
    return {
      predict(x) {
        const [a, b] = cell(x).p
        return (1 + b - a) / 2
      },
      update(x, k, y) {
        const s = cell(x)
        observe(s, 'original', k, y)
        cells.set(x.join(), s)
      },
    }
  }
  if (name === 'archive') {
    const events = []
    return {
      predict(x) {
        let a = 1,
          b = 2
        const key = x.join()
        for (const [id, y] of events)
          if (id === key) {
            a += y
            b++
          }
        return a / b
      },
      update(x, k, y) {
        events.push([x.join(), k ? y : 1 - y])
      },
    }
  }
  const neural = name === 'net' || name === 'frozen'
  const r = rng(seed, 3)
  const hidden = neural ? list(12, () => list(8, () => r() - 0.5)) : []
  const weights = zeros(neural ? 13 : name === 'pairs' ? 29 : 8)
  function representation(x) {
    if (!neural) return features(x, name === 'pairs')
    const v = [1, ...x]
    return [1, ...hidden.map((a) => Math.tanh(dot(a, v)))]
  }
  const predict = (x) => logistic(dot(weights, representation(x)))
  function update(x, k, y) {
    const v = representation(x),
      err = 0.04 * ((k ? y : 1 - y) - logistic(dot(weights, v)))
    for (let h = 0; h < hidden.length; h++) {
      const step = err * weights[h + 1] * (1 - v[h + 1] ** 2)
      for (let j = 0; j < 8; j++) hidden[h][j] += step * (j ? x[j - 1] : 1)
    }
    for (let j = 0; j < v.length; j++) weights[j] += err * v[j]
  }
  return { predict, weights, hidden, update: name === 'frozen' ? undefined : update }
}
export const decide = (p) => (p > 0.55 ? 1 : p < 0.45 ? 0 : null)
export function measure(grid, probs, flip = false) {
  const m = { direction: 0, mse: 0, correct: 0, wrong: 0, rest: 0, changed: 0 }
  const actions = new Map(grid.map(({ x }, i) => [x.join(), decide(probs[i])]))
  for (const [i, row] of grid.entries()) {
    const truth = flip ? 1 - row.p : row.p,
      p = probs[i],
      a = decide(p)
    m.mse += (p - truth) ** 2 / grid.length
    m.changed += Number(a !== actions.get(row.other.join()))
    if (a === null) m.rest++
    else if (truth !== 0.5 && a === Number(truth > 0.5)) m.correct++
    else m.wrong++
    if (truth === 0.5) m.direction = null
    else m.direction += (p === 0.5 ? 0.5 : Number(p > 0.5 === truth > 0.5)) / grid.length
  }
  return m
}
export function fit(env, name, seed, free) {
  const agent = policy(name, seed),
    scores = {},
    raw = {}
  function probe(label, grid) {
    const p = grid.map((row) => agent.predict(row.x))
    scores[label] = measure(grid, p)
    raw[label] = p
    if (label === 'before') scores.locked = measure(grid, p, true)
  }
  probe('start', env.held)
  let path = '',
    actions = 0,
    updates = 0,
    success = 0
  for (const [i, { x, coin, explore, out }] of env.tape.entries()) {
    const p = agent.predict(x)
    const k = !free || explore ? coin : decide(p)
    if (k === null) path += '-'
    else {
      const y = out[k]
      path += String(2 * k + y)
      actions++
      success += y
      if (agent.update) {
        agent.update(x, k, y)
        updates++
      }
    }
    if (i === 511) {
      probe('seen', env.train)
      probe('before', env.held)
    }
    if (i === 639 || i === 1023) {
      const label = i === 639 ? 'early' : 'end'
      const ps = env.held.map((row) => agent.predict(row.x))
      scores[label] = measure(env.held, ps, true)
      raw[label] = ps
    }
  }
  return { path, actions, updates, success, raw, scores }
}
