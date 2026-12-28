import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { pause, resume, step } from './engine.mjs'

import { trace } from './meta-study.mjs'

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
])
export function lab(initial, store) {
  let s = initial,
    busy = false
  const operations = new Map([
    [
      '/step',
      async () => {
        if (s.agents[s.queue[0]?.agent]?.model.startsWith('remote:'))
          throw Error('HTTP 模型仅允许在命令行推进')
        if (!(await step(s))) {
          store.save(s)
          throw Error('已暂停、队列为空或预算不足')
        }
      },
    ],
    ['/snapshot', () => store.snapshot(s)],
    [
      '/restore',
      () => {
        s = store.restore(s)
      },
    ],
    ['/resume', () => resume(s)],
    ['/pause', () => pause(s)],
  ])
  return createServer(async (req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    )
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    function json(code, value) {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    const host = '127.0.0.1:' + req.socket.localPort
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
      return json(403, { error: '仅本机同源' })
    const path = req.url
    try {
      if (req.method === 'GET') {
        if (files.has(path)) {
          const [file, mime] = files.get(path)
          res.setHeader('Content-Type', mime + '; charset=utf-8')
          return res.end(readFileSync(new URL('../web/' + file, import.meta.url)))
        }
        if (path === '/state')
          return json(200, {
            ...s,
            queue: s.queue.map(({ at, type, topic, agent }) => ({ at, type, topic, agent })),
          })
        if (path === '/escape')
          return json(200, JSON.parse(readFileSync(new URL('../results/escape.json', import.meta.url))))
        const drill = /^\/meta\/(\d{4})\/(stable|changing|rumor)$/.exec(path)
        if (path === '/meta' || drill) {
          const report = JSON.parse(readFileSync(new URL('../results/meta.json', import.meta.url)))
          return json(200, drill ? trace(report, Number(drill[1]), drill[2]) : report)
        }
        if (path === '/lives')
          return json(200, JSON.parse(readFileSync(new URL('../results/lives.json', import.meta.url))))
        if (path === '/review')
          return json(200, JSON.parse(readFileSync(new URL('../results/review.json', import.meta.url))))
        if (path === '/results')
          return json(
            200,
            JSON.parse(readFileSync(new URL('../results/baseline.json', import.meta.url))),
          )
      }
      if (req.method !== 'POST' || !operations.has(path)) return json(404, { error: '无此操作' })
      if (req.headers['x-lab'] !== '1') return json(403, { error: '缺少实验室请求头' })
      if (busy) return json(409, { error: '正在处理' })
      busy = true
      try {
        await operations.get(path)()
        store.save(s)
        json(200, { ok: true })
      } finally {
        busy = false
      }
    } catch (err) {
      json(400, { error: err.message })
    }
  })
}
