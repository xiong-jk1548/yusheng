import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openStore } from './store.mjs'
import { createHome, apply, viewHome, digest, inspect, replay, publicOps, hostOps } from './nursery.mjs'

export function session(dir, options = {}, warm = 0) {
  const store = openStore(join(dir, 'nursery-v1'))
  try {
    let s = store.load()
    if (!s) {
      s = createHome(options)
      warm = Math.min(warm, Math.floor(s.limits.turns / s.ids.length))
      if (warm) apply(s, { op: 'step', steps: warm, id: s.ids[0] })
      store.save(s)
    } else {
      if (
        s.domain !== 'nursery-1' ||
        (options.ids && JSON.stringify(options.ids) !== JSON.stringify(s.ids)) ||
        (options.host !== undefined && options.host !== s.host)
      )
        throw Error('记录与入口或伙伴名单不符')
      replay(s)
      // No renderer survives a process restart. Do not reissue or infer the result.
      if (s.host && (s.flight || s.ids.some((id) => s.agents[id].held))) {
        apply(s, { op: 'disconnect' })
        store.save(s)
      }
    }
    function command(c) {
      if (c.op === 'restore') {
        if (s.flight) throw Error('请先等动作完成')
        const high = s.seq
        // The shared store retains expenditure, archives the superseded branch and logs the restore.
        s = store.restore(s, (prev, archive) => {
          prev.seq = high + 1
          prev.logs.at(-1).id = prev.seq
          prev.journal.push({ op: 'restored', usage: structuredClone(prev.usage), seq: high, archive })
        })
        return
      }
      const next = structuredClone(s)
      let result
      if (c.op === 'snapshot') {
        if (next.flight || (next.host && next.ids.some((id) => next.agents[id].held)))
          throw Error('请先等动作完成并放下伙伴')
        next.journal.push({ op: 'snapshot' })
        store.snapshot(next)
      } else {
        result = apply(next, c)
        store.save(next)
      }
      s = next
      return result
    }
    return {
      command,
      close: store.close,
      view: (id) => viewHome(s, id),
      digest: (id) => digest(s, id),
      inspect: (id, n) => inspect(s, id, n),
      replay: () => replay(s),
    }
  } catch (e) {
    store.close()
    throw e
  }
}

const assets = new Map([
  ['/', ['nursery.html', 'text/html']],
  ['/nursery.js', ['nursery.js', 'text/javascript']],
  ['/nursery.css', ['nursery.css', 'text/css']],
  ['/home-stage.js', ['home-stage.js', 'text/javascript']],
])
export function localServer(db, hostPage = null) {
  // Ephemeral generation, never persisted. Stale pages cannot settle or cancel a new flight.
  let driver = null
  return createServer(async (req, res) => {
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body))
    }
    const host = '127.0.0.1:' + req.socket.localPort
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    )
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
      return json(403, { error: '仅限本机同源' })
    try {
      const url = new URL(req.url, 'http://' + host),
        path = url.pathname,
        id = url.searchParams.get('id') ?? undefined
      if (req.method === 'GET') {
        if (assets.has(path)) {
          const [file, type] = assets.get(path)
          res.setHeader('Content-Type', type + '; charset=utf-8')
          return res.end(readFileSync(new URL('../web/' + file, import.meta.url)))
        }
        if (path === '/view') return json(200, db.view(id))
        if (path === '/brief') return json(200, db.digest(id))
        if (path === '/entry') return json(200, db.inspect(id, Number(url.searchParams.get('n'))))
        if (hostPage && hostPage(path, res)) return
      }
      if (req.method !== 'POST' || !(path === '/do' || (path === '/stage' && hostPage)))
        return json(404, { error: '无此入口' })
      if (
        req.headers.origin !== 'http://' + host ||
        req.headers['x-home'] !== '1' ||
        !/^application\/json\b/.test(req.headers['content-type'] || '')
      )
        return json(403, { error: '仅限本地操作' })
      const parts = []
      let size = 0
      for await (const part of req) {
        size += part.length
        if (size > 8192) return json(413, { error: '数据过长' })
        parts.push(part)
      }
      const c = JSON.parse(Buffer.concat(parts).toString())
      if (path === '/stage') {
        if (c.op === 'connect') {
          db.command({ op: 'disconnect' })
          driver = randomUUID()
          const { members, round, paused } = db.view()
          return json(200, {
            driver,
            paused,
            rooms: round ? Object.fromEntries(members.map((m) => [m.id, m.room])) : null,
          })
        }
        if (!driver || req.headers['x-driver'] !== driver) throw Error('连接已过期，请刷新家园')
        if (!hostOps.includes(c.op)) throw Error('禁止操作')
        const result = db.command(c)
        if (c.op === 'disconnect') driver = null
        return json(200, c.op === 'cast' ? { intent: result } : { ok: true })
      }
      if (!publicOps.includes(c.op) && !['manual', 'letter'].includes(c.op)) throw Error('禁止操作')
      if (c.op === 'manual' || c.op === 'letter') {
        if (req.headers['x-reviewed'] !== 'operator') throw Error('需操作者审核确认')
      }
      db.view(c.id)
      db.command(c)
      if (c.op === 'restore') driver = null
      return json(200, db.view(c.id))
    } catch (e) {
      json(400, {
        error: e.code ? '存储或输入异常' : e instanceof SyntaxError ? '无效 JSON' : e.message,
      })
    }
  })
}
export function listen(db, server, port, route = '') {
  const stop = () => server.close(() => db.close())
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  server.once('error', (e) => {
    db.close()
    console.error(e.message)
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () =>
    console.log('余生 · http://127.0.0.1:' + server.address().port + route),
  )
}
