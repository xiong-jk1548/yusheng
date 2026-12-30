// Browser + Node. Only the trusted host supplies capabilities. Intents are JSON data.
const rooms = ['lounge', 'terrace']
const labels = ['客厅', '观星露台']
const gestures = ['pet', 'carry', 'land']
const actions = ['walk', 'stars', 'rest', 'visit', ...gestures]
const keys = ['id', 'agent', 'action', 'room', 'target']
const validName = (s) => typeof s === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(s)

function parseIntent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return
  const fields = Object.getOwnPropertyDescriptors(input)
  if (
    Reflect.ownKeys(fields).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(fields, k) && Object.hasOwn(fields[k], 'value'))
  )
    return
  const [id, agent, action, room, target] = keys.map((k) => fields[k].value)
  if (!Number.isSafeInteger(id) || id < 0 || !validName(agent) || !actions.includes(action)) return
  if (action === 'visit' ? !validName(target) || agent === target : target !== null) return
  if (action === 'rest' ? room !== 'rest' : !rooms.includes(room)) return
  if (action === 'stars' && room !== 'terrace') return
  return { id, agent, action, room, target }
}

export function createHomeBridge({ people, world, allowInvite = false, walker, route }) {
  if (
    !Array.isArray(people) ||
    !people.length ||
    !world ||
    (walker !== undefined && typeof walker !== 'function') ||
    (route !== undefined && typeof route !== 'function')
  )
    throw new TypeError('Invalid home bridge configuration')
  const ids = Array.from(people, (p) => p?.id)
  const indices = new Map(ids.map((name, index) => [name, index]))
  if (!ids.every(validName) || indices.size !== ids.length)
    throw new TypeError('Invalid or duplicate partner ID')
  const aligned = () => people.length === ids.length && ids.every((id, i) => people[i]?.id === id)
  const visible = (i, current) => !!labels[current] && world.locate(i) === labels[current]
  let latest = -1

  // A real gesture is attributed where the host still knows which actor was touched.
  function gesture(index, action) {
    try {
      if (
        !Number.isSafeInteger(index) ||
        index < 0 ||
        index >= ids.length ||
        !gestures.includes(action) ||
        !aligned() ||
        world.available(index) !== true ||
        !Number.isInteger(world.current) ||
        !visible(index, world.current)
      )
        return null
      return { agent: ids[index], action }
    } catch {
      return null
    }
  }

  function dispatch(input) {
    const intent = parseIntent(input)
    if (!intent) return { id: null, status: 'rejected', reason: 'invalid' }
    const { id, agent, action, room, target } = intent
    const receipt = (status, reason) => ({ id, status, reason })
    const skip = (reason) => receipt('skipped', reason)
    const request = (reason) => receipt('requested', reason)
    const index = indices.get(agent)
    const targetIndex = target === null ? null : indices.get(target)
    if (index === undefined || targetIndex === undefined) return receipt('rejected', 'identity')
    if (id <= latest) return receipt('rejected', 'stale')
    // Claim before calling the host, including uncertain, skipped and re-entrant attempts.
    latest = id
    try {
      if (!aligned()) return receipt('rejected', 'roster')
      if (
        world.available(index) !== true ||
        (targetIndex !== null && world.available(targetIndex) !== true)
      )
        return skip('asset')
      if (gestures.includes(action)) {
        // Already handled at the host. Never synthesize another pet/carry/land.
        return world.current === rooms.indexOf(room) && visible(index, world.current)
          ? receipt('observed', 'gesture')
          : skip('offstage')
      }
      const job = { index, action, room, targetIndex, id }
      if (route) return route(job) === true ? request('route') : skip('route-declined')

      const location = world.locate(index)
      if (action === 'rest') {
        return location === '休息中' ? receipt('observed', 'rest') : skip('rest-unavailable')
      }
      const current = rooms.indexOf(room)
      if (world.current !== current) return skip('camera')
      if (targetIndex !== null && !visible(targetIndex, current)) return skip('target-offstage')
      if (location !== labels[current]) {
        if (![...labels, '休息中'].includes(location)) return skip('offstage')
        if (allowInvite !== true) return skip('invite-disabled')
        if (world.canInvite(index) !== true || world.invite(index) !== true)
          return skip('invite-declined')
        return request('invite')
      }

      if (walker) return walker(job) === true ? request('walker') : skip('walker-declined')
      if (action === 'visit' && typeof world.greet === 'function') {
        world.greet(index)
        return request('greet')
      }
      return skip('walker-unavailable')
    } catch {
      // The host might have acted before throwing. Do not expose exception data or retry.
      return receipt('rejected', 'host-error')
    }
  }

  return { dispatch, gesture }
}
