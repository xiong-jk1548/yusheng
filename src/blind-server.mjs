import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { start, send, view } from './blind.mjs'
import { grade } from './blind-score.mjs'

const pages = new Map([
  ['/', ['blind.html', 'text/html']],
  ['/blind.js', ['blind.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/blind.css', ['blind.css', 'text/css']],
])
export function serve(dir) {
  return createServer(async (req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const json = (code, value) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    const host = '127.0.0.1:' + req.socket.localPort
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
      return json(403, { error: '仅本机同源' })
    try {
      if (req.method === 'GET') {
        if (pages.has(req.url)) {
          const [file, mime] = pages.get(req.url)
          res.setHeader('Content-Type', mime + '; charset=utf-8')
          return res.end(readFileSync(new URL('../web/' + file, import.meta.url)))
        }
        if (req.url === '/view') return json(200, view(dir))
      }
      if (req.method !== 'POST' || !['/start', '/submit', '/score'].includes(req.url))
        return json(404, { error: '无此入口' })
      if (req.headers['x-blind'] !== '1' || req.headers.origin !== 'http://' + host)
        return json(403, { error: '缺少同源操作标识' })
      const parts = []
      let size = 0
      for await (const part of req) {
        size += part.length
        if (size > 150000) return json(413, { error: '输入过长' })
        parts.push(part)
      }
      const o = JSON.parse(Buffer.concat(parts).toString())
      if (req.url === '/start') return json(200, start(dir, o.track, o.operator))
      if (req.url === '/submit') return json(200, send(dir, o.revision, o.raw, o.note))
      return json(200, grade(dir))
    } catch (e) {
      return json(400, { error: e.code ? '记录不可写或不完整，请核对目录' : e.message })
    }
  })
}
