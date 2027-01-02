import { seal, trial, contexts } from './world.mjs'
import { make, names, groups, options } from './model.mjs'
import { target, pick } from '../factor/model.mjs'
import { random } from '../../src/scenario.mjs'
import assert from 'node:assert/strict'
const records = []
for (let seed = 9601; seed <= 9624; seed++) {
  const rng = random(seed * 50021)
  let band = 70000000 + 10000 * (seed - 9601)
  for (const c of contexts.slice(0, 20)) {
    const g = groups(c),
      agents = names.map(make),
      log = [],
      reads = []
    function act(x) {
      const menu = options(x),
        m = menu[Math.floor(rng() * menu.length)],
        miss = rng() < 0.08
      const { row, menus } = trial(band++, x, m, false, miss, ['wait', 'wait'])
      assert.deepEqual(menus[2], menu)
      const y = target('O', row[5], { water: 3, tend: 2, drain: 2, wait: 0 }[m])
      log.push([x, m, y, band - 1, row])
      for (const a of agents) a.update(x, m, y, 1)
    }
    for (const x of g.seen) for (let j = 0; j < 6; j++) act(x)
    for (let j = 0; j <= 8; j++) {
      if (j) act(c)
      if ([0, 1, 8].includes(j))
        reads.push(
          agents.map((a) =>
            Object.fromEntries(
              Object.values(g)
                .flat()
                .map((x) => [x, pick(a, { context: x, choices: options(x) }, 0, 0).scores]),
            ),
          ),
        )
    }
    records.push({ seed, c, log, reads })
  }
}
seal('training', records)
