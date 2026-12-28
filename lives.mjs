import { parseArgs, isDeepStrictEqual } from 'node:util'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { join } from 'node:path'
import { lifeStudy, histories } from './src/lives.mjs'
import { archiveStudy } from './src/archive.mjs'
import { hash } from './src/review-study.mjs'

const json = (x) => JSON.stringify(x, null, 2) + '\n'
function calculate(seed) {
  const { summary, raw } = lifeStudy(seed)
  const archive = archiveStudy(seed)
  summary.archive = archive.summary
  summary.archiveHash = hash(archive.raw)
  return { summary, raw: { lives: raw, archive: archive.raw } }
}

function write(dir, seed) {
  const { summary, raw } = calculate(seed)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(join(dir, 'report.json'), json(summary))
  writeFileSync(join(dir, 'events.json.gz'), gzipSync(JSON.stringify(raw)), { mode: 0o600 })
  return summary
}

function compact(s) {
  const byAgent = Object.fromEntries(
    [...histories, 'blank'].map((id) => {
      const { hits, checks, utility, wrongEpisodes, wrongRounds, delay, stableLoss, helped, harmed } =
        s.transfer[id]
      return [
        id,
        {
          ...s.training[id]?.habits,
          hits,
          checks,
          utility,
          wrongEpisodes,
          wrongRounds,
          delay,
          stableLoss,
          helped,
          harmed,
        },
      ]
    }),
  )
  const interventions = Object.fromEntries(
    histories.map((id) => [
      id,
      Object.fromEntries(['noHazard', 'noTrust', 'noCheck'].map((k) => [k, s.controls[id][k].utility])),
    ]),
  )
  return { seed: s.seed, byAgent, interventions, traceHash: s.traceHash, archiveHash: s.archiveHash }
}
function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { dir: { type: 'string' }, seed: { type: 'string' }, episode: { type: 'string' } },
  })
  const command = positionals[0] ?? 'study'
  const seed = Number(values.seed ?? 42)
  if (!Number.isSafeInteger(seed) || positionals.length > 1) throw Error('请检查命令与种子')
  const dir = values.dir ?? '.lab/lives'
  if (values.episode !== undefined && command !== 'trace') throw Error('--episode 仅用于 trace')
  if (command === 'trace') {
    const index = Number(values.episode ?? 24)
    const { raw } = lifeStudy(seed)
    const e = raw.runs.changing.episodes[index]
    if (!e || !Number.isInteger(index)) throw Error('样本号 0–39')
    console.log('种子', seed, '样本', index, '情境', e.scene, '以多变经历为焦点')
    console.table(
      e.rows.map(
        (
          {
            round,
            prior,
            confidence,
            cue,
            claim,
            score,
            threshold,
            plan,
            check,
            reading,
            choice,
            truth,
          },
          i,
        ) => ({
          round,
          prior,
          confidence,
          cue,
          claim,
          score,
          threshold,
          plan,
          check,
          reading,
          choice,
          truth,
          noCheck: raw.controls.changing.noCheck.episodes[index].rows[i].choice,
          stable: raw.runs.stable.episodes[index].rows[i].choice,
          rumor: raw.runs.rumor.episodes[index].rows[i].choice,
          blank: raw.runs.blank.episodes[index].rows[i].choice,
        }),
      ),
    )
    console.log(json({ roots: e.roots, chain: e.chain, versions: e.versions }))
  } else if (command === 'study') {
    const summary = write(dir, seed)
    console.table(compact(summary).byAgent)
    console.log('离线原始记录和摘要', dir)
  } else if (command === 'replay') {
    const { summary, raw } = calculate(seed)
    const path = values.dir ? join(dir, 'report.json') : new URL('./results/lives.json', import.meta.url)
    if (!isDeepStrictEqual(summary, JSON.parse(readFileSync(path))))
      throw Error('摘要或原始轨迹校验失败')
    if (values.dir) {
      const saved = JSON.parse(gunzipSync(readFileSync(join(dir, 'events.json.gz'))))
      if (hash(saved) !== hash(raw)) throw Error('原始数据与重放不符')
    }
    console.log('三种人生和档案核查重放通过，种子', seed)
  } else if (command === 'replicate') {
    if (values.seed) throw Error('追加复验固定为 43 至 52')
    const rows = Array.from({ length: 10 }, (_, i) => compact(write(join(dir, String(i + 43)), i + 43)))
    writeFileSync(join(dir, 'replications.json'), json(rows))
    console.table(
      rows.map(({ seed, byAgent }) => ({
        seed,
        ...Object.fromEntries(Object.entries(byAgent).map(([k, v]) => [k, v.utility])),
      })),
    )
  } else if (command === 'inspect') {
    if (!existsSync(join(dir, 'events.json.gz'))) throw Error('请先运行 study，或指定包含事件包的目录')
    writeFileSync(
      join(dir, 'events.json'),
      json(JSON.parse(gunzipSync(readFileSync(join(dir, 'events.json.gz'))))),
    )
    console.log('解压到', join(dir, 'events.json'))
  } else throw Error('可用命令 study / replay / replicate / inspect / trace')
}
try {
  main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
