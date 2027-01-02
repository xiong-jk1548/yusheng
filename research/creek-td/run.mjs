import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { runCoupledWorld } from './creek-sandbox.mjs'

export const armConfigs = {
  base: {},
  frozen: { learn: false },
  silent: { social: false },
  creditOnly: { creditFix: true },
  socialOnly: { socialFix: true },
  combined: { creditFix: true, socialFix: true },
  combined_dry: { creditFix: true, socialFix: true, returns: false },
}

export const armNames = Object.keys(armConfigs)

if (process.argv[2] === 'study' || process.argv[2] === 'verify') {
  const mode = process.argv[2]
  const t0 = Date.now()
  const records = []

  for (let seed = 9801; seed <= 9820; seed++) {
    for (const arm of armNames) {
      const res = runCoupledWorld({ seed, config: armConfigs[arm], steps: 4800 })
      assert.equal(res.meta.clamped, false, `Weight clamped in seed=${seed} arm=${arm}`)
      records.push({ seed, arm, half: res.half, end: res.end, meta: res.meta })
    }
  }

  const outUrl = new URL('../../results/creek-td/records.json', import.meta.url)
  const text = '[\n' + records.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n'
  if (mode === 'study') {
    mkdirSync(new URL('../../results/creek-td/', import.meta.url), { recursive: true })
    writeFileSync(outUrl, text, { flag: 'wx' })
  } else {
    assert.ok(readFileSync(outUrl, 'utf8') === text, 'records.json replay mismatch')
  }
  console.log(`creek-td ${mode} ${records.length} worlds in ${Date.now() - t0}ms`)
}
