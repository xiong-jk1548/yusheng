import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { runCreekSideWorld } from './sandbox.mjs'

const armConfigs = {
  base: {},
  silent: { social: false },
  silent_credit: { social: false, creditFix: true },
  side_note: { creditFix: true, sideChannel: true },
  side_note_dry: { creditFix: true, sideChannel: true, returns: false },
}

const armNames = Object.keys(armConfigs)

if (process.argv[2] === 'study' || process.argv[2] === 'verify') {
  const mode = process.argv[2]
  const t0 = Date.now()
  const records = []

  for (let seed = 9901; seed <= 9920; seed++) {
    for (const arm of armNames) {
      const res = runCreekSideWorld({ seed, config: armConfigs[arm], steps: 4800 })
      assert.equal(res.meta.clamped, false, `Weight clamped seed=${seed} arm=${arm}`)
      records.push({ seed, arm, half: res.half, end: res.end, meta: res.meta })
    }
  }

  const outUrl = new URL('../../results/creek-side/records.json', import.meta.url)
  const text = '[\n' + records.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n'
  if (mode === 'study') {
    mkdirSync(new URL('../../results/creek-side/', import.meta.url), { recursive: true })
    writeFileSync(outUrl, text, { flag: 'wx' })
  } else {
    assert.ok(readFileSync(outUrl, 'utf8') === text, 'records.json replay mismatch')
  }
  console.log(`creek-side ${mode} ${records.length} worlds in ${Date.now() - t0}ms`)
}
