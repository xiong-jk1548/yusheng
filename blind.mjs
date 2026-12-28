import { parseArgs } from 'node:util'
import { resolve, dirname } from 'node:path'
import { readFileSync, mkdirSync } from 'node:fs'
import { start, send, view } from './src/blind.mjs'
import { grade } from './src/blind-score.mjs'
import { serve } from './src/blind-server.mjs'
const { positionals, values: o } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(
    'dir track product model mode sessions revision note port'
      .split(' ')
      .map((k) => [k, { type: 'string' }]),
  ),
})
try {
  const cmd = positionals[0] ?? 'web'
  const dir = resolve(o.dir ?? '.lab/manual')
  const print = (v) => console.log(JSON.stringify(v, null, 2))
  if (cmd === 'web' || cmd === 'start') mkdirSync(dirname(dir), { recursive: true })
  if (cmd === 'web') {
    const port = Number(o.port ?? 4183)
    const server = serve(dir)
    server.listen(port, '127.0.0.1', () =>
      console.log('人工盲测 http://127.0.0.1:' + server.address().port),
    )
  } else if (cmd === 'start') {
    const { product, model, mode, sessions } = o
    print(start(dir, o.track ?? 'pilot', { product, model, mode, sessions }))
  } else if (cmd === 'show') print(view(dir))
  else if (cmd === 'prompt') {
    const { text } = view(dir)
    if (!text) throw Error('无待转发输入')
    process.stdout.write(text)
  } else if (cmd === 'submit') print(send(dir, o.revision, readFileSync(0, 'utf8'), o.note))
  else if (cmd === 'score') print(grade(dir))
  else throw Error('详见 docs/blind.md')
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
