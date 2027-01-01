import { createHash } from 'node:crypto'
import { random } from './scenario.mjs'
import { createEco, labor, person } from './ecology.mjs'
import { calibrate, select, predict, forecast } from './question.mjs'

export const modes = ['R', 'G', 'Q', 'F']
function stream(seed, key) {
  const rand = random(
    createHash('sha256')
      .update('question/' + seed + '/' + key)
      .digest()
      .readUInt32LE(),
  )
  const bit = () => Number(rand() < 0.5)
  function mix(values) {
    const a = values.slice()
    for (let n = a.length; n > 1; n--) {
      const i = Math.floor(rand() * n)
      ;[a[n - 1], a[i]] = [a[i], a[n - 1]]
    }
    return a
  }
  return { rand, bit, mix }
}
const attribute = (sample, index) => (sample >> index) & 1
export function design(seed) {
  const { mix, bit } = stream(seed, 'lab')
  const ids = mix([0, 1, 2, 3, 4, 5])
  const axis = ids.map((x) => Number(x >= 3))
  const flip = ids.map(bit)
  const lamp = ids.map(bit)
  const types = mix([0, 1, 2, 3])
  const rows = []
  const order = mix([0, 1, 2, 3, 4, 5])
  for (const [site, filters] of [order.slice(0, 3), order.slice(3)].entries()) {
    for (const filter of filters) {
      const pays = mix([0, 0, 1, 1])
      types.forEach((code, sample) => {
        const light = attribute(code, 1 - axis[filter]) ^ lamp[filter]
        const mark = attribute(code, axis[filter]) ^ flip[filter] ^ light
        rows.push({ site, sample, filter, light, mark, pay: pays[sample] })
      })
    }
  }
  const first = bit()
  const trials = Array.from({ length: 8 }, (_, t) => {
    const pub = stream(seed, 'setup' + t),
      hidden = stream(seed, 'truth' + t),
      policy = stream(seed, 'actor' + t)
    const type = hidden.bit() + 2 * hidden.bit()
    const signals = [0, 1].map((a) => {
      const [missing, probe, hold] = pub.mix(axis.flatMap((x, i) => (x === a ? [i] : [])))
      const question = { filter: missing, light: pub.bit() }
      const option = { filter: probe, light: pub.bit(), accuracy: (t + first) % 2 === a ? 7 / 8 : 5 / 8 }
      const test = { filter: hold, light: pub.bit() }
      const signal = (f) => attribute(type, a) ^ flip[f]
      const error = Number(hidden.rand() >= option.accuracy)
      return {
        question,
        option,
        test,
        answer: signal(missing),
        error,
        mark: signal(probe) ^ option.light ^ error,
        expected: signal(hold) ^ test.light,
      }
    })
    return { type, signals, draw: policy.rand(), tie: policy.bit(), pay: pub.bit() }
  })
  return { seed, rows, lab: { axis, flip, types, lamp }, trials }
}
// The selector receives only local calibration, the two visible opportunities,
// a coupled random draw and (for Q/F) the damaged page. No channel index.
export function packet(mode, trial, q, mirror) {
  const { signals, draw } = trial
  const options = [0, 1].map((z) => ({ ...signals[z ^ mirror].option }))
  const packet = { options, draw }
  if (mode === 'Q' || mode === 'F') packet.question = { ...signals[q].question }
  return packet
}
export function observe(model, trial, q, mirror, site) {
  const { signals, tie } = trial
  const { option, mark } = signals[site ^ mirror]
  const observation = { option: { ...option }, mark }
  const question = { ...signals[q].question }
  const after = predict(model, question, tie, observation)
  const forecasts = signals.map((x) => forecast(model, observation, { ...x.test }, tie))
  return { mark, after, forecasts }
}
export function simulate(design) {
  const { rows, trials } = design,
    model = calibrate(rows)
  const runs = []
  for (const mode of modes)
    for (const q of [0, 1])
      for (const mirror of [0, 1]) {
        const eco = createEco()
        function work(read) {
          labor(eco, 'solo', null, 1, false)
          labor(eco, 'solo', null, 1, false)
          const result = read?.()
          labor(eco, 'solo', null, 0, true)
          return result
        }
        for (const _ of rows) work()
        const ledger = trials.map((trial) => {
          const { options, draw, question } = packet(mode, trial, q, mirror)
          const before = predict(model, { ...trial.signals[q].question }, trial.tie)
          const site = select(mode, model, options, draw, question)
          const result = work(() => observe(model, trial, q, mirror, site))
          return {
            before,
            site,
            ...result,
            energy: person(eco, 'solo').energy,
          }
        })
        runs.push({
          mode,
          q,
          mirror,
          ledger,
          steps: 4 * ledger.length,
          spent: eco.totals.spent,
          restored: eco.totals.restored,
        })
      }
  return { ...design, runs }
}
