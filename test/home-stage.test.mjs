import test from 'node:test'
import assert from 'node:assert/strict'
import { createHomeBridge } from '../web/home-stage.js'

const intent = (id, action = 'walk', room = 'lounge', target = null) => ({
  id,
  action,
  agent: 'ash',
  room,
  target,
})

function stage(options = {}) {
  const people = ['ash', 'birch', 'cedar', 'dune', 'elm'].map((id) => ({ id }))
  const locations = ['客厅', '观星露台', '休息中', '客厅', '场景素材暂缺']
  const calls = []
  const world = {
    current: 0,
    available(i) {
      return locations[i] !== '场景素材暂缺'
    },
    locate(i) {
      return locations[i]
    },
    canInvite(i) {
      return this.available(i)
    },
    invite(i) {
      calls.push(['invite', i])
      return true
    },
    greet(i) {
      calls.push(['greet', i])
    },
    perform(i) {
      calls.push(['perform', i])
    },
    move(i) {
      calls.push(['move', i])
    },
  }
  return { people, world, locations, calls, ...createHomeBridge({ people, world, ...options }) }
}

test('strict protocol, no invented capabilities or untrusted code', () => {
  const { dispatch, calls } = stage({ route: (job) => calls.push(job) })
  for (const bad of [
    null,
    [],
    'walk',
    { action: 'move' },
    { id: -1 },
    { id: 1.5 },
    { id: 2 ** 53 },
    { action: 'constructor' },
    { action: 'stars' },
    { agent: 'ASh' },
    { action: 'visit' },
    { target: 'birch' },
    { action: 'visit', target: 'ash' },
    { room: 'rest' },
    { action: 'rest' },
    { allowInvite: true },
    { agent: '<img onerror=foo>' },
    { action: 'visit', target: '../' },
    { agent: 'ash\n' },
  ]) {
    const value = bad && bad.constructor === Object ? { ...intent(0), ...bad } : bad
    assert.deepEqual(dispatch(value), { id: null, status: 'rejected', reason: 'invalid' })
  }
  const malicious = {
    ...intent(0),
    get action() {
      calls.push('getter')
      return 'walk'
    },
  }
  assert.equal(dispatch(malicious).reason, 'invalid')
  assert.equal(dispatch({ ...intent(0), agent: 'unknown' }).reason, 'identity')
  assert.equal(dispatch(intent(0, 'visit', 'lounge', 'unknown')).reason, 'identity')
  assert.deepEqual(calls, [])
  assert.throws(() => stage({ people: [{ id: 'ash' }, { id: 'ash' }] }), /duplicate/)
  assert.throws(() => stage({ people: [{ id: '<x>' }] }), /Invalid/)
})

test('roster drift or collision cannot move another actor', () => {
  for (const mutate of [
    (p) => p.reverse(),
    (p) => {
      p[4].id = 'ash'
    },
    (p) => p.pop(),
  ]) {
    const { people, dispatch, gesture, calls } = stage()
    mutate(people)
    assert.equal(dispatch(intent(0, 'visit', 'lounge', 'dune')).reason, 'roster')
    assert.equal(gesture(0, 'pet'), null)
    assert.deepEqual(calls, [])
  }
})

test('fallbacks never switch camera, select instead of walk, or force rest', () => {
  const { dispatch, calls, world } = stage()
  assert.equal(dispatch(intent(1)).reason, 'walker-unavailable')
  assert.equal(dispatch(intent(2, 'stars', 'terrace')).reason, 'camera')
  assert.equal(dispatch(intent(3, 'rest', 'rest')).reason, 'rest-unavailable')
  assert.equal(dispatch({ ...intent(4, 'rest', 'rest'), agent: 'cedar' }).status, 'observed')
  assert.equal(dispatch({ ...intent(5), agent: 'birch' }).reason, 'invite-disabled')
  assert.equal(dispatch(intent(6, 'visit', 'lounge', 'birch')).reason, 'target-offstage')
  assert.deepEqual(dispatch(intent(7, 'visit', 'lounge', 'dune')), {
    id: 7,
    status: 'requested',
    reason: 'greet',
  })
  assert.equal(world.current, 0)
  assert.deepEqual(calls, [['greet', 0]])
})

test('invite requires explicit local consent, target on stage and two host approvals', () => {
  const offstage = { ...intent(0), agent: 'cedar' }
  assert.equal(stage({ allowInvite: 'yes' }).dispatch(offstage).reason, 'invite-disabled')
  const { dispatch, world, calls } = stage({ allowInvite: true })
  assert.equal(dispatch({ ...offstage, action: 'visit', target: 'birch' }).reason, 'target-offstage')
  assert.equal(dispatch({ ...offstage, id: 1 }).reason, 'invite')
  world.invite = () => false
  assert.equal(dispatch({ ...offstage, id: 2 }).reason, 'invite-declined')
  world.canInvite = () => false
  world.invite = () => assert.fail('must not be invited')
  assert.equal(dispatch({ ...offstage, id: 3 }).reason, 'invite-declined')
  assert.deepEqual(calls, [['invite', 2]])
})

test('walker only receives indices in the current room, no second action on decline', () => {
  const jobs = []
  const { dispatch, world, calls } = stage({
    walker(job) {
      jobs.push(job)
      return job.action === 'stars'
    },
  })
  assert.equal(dispatch(intent(0, 'visit', 'lounge', 'dune')).reason, 'walker-declined')
  assert.equal(dispatch(intent(1, 'stars', 'terrace')).reason, 'camera')
  world.current = 1
  assert.equal(dispatch({ ...intent(2, 'stars', 'terrace'), agent: 'birch' }).reason, 'walker')
  assert.deepEqual(jobs, [
    { index: 0, action: 'visit', room: 'lounge', targetIndex: 3, id: 0 },
    { index: 1, action: 'stars', room: 'terrace', targetIndex: null, id: 2 },
  ])
  assert.deepEqual(calls, [])
})

test('opt-in route takes precedence, crosses rooms and refuses absent assets', () => {
  const jobs = []
  const { dispatch, calls, world } = stage({
    route(job) {
      jobs.push(job)
      return job.action !== 'visit'
    },
    walker() {
      assert.fail('route has priority')
    },
    allowInvite: true,
  })
  world.locate = () => assert.fail('route controls room occupancy')
  assert.equal(dispatch(intent(0, 'walk')).status, 'requested')
  assert.deepEqual(dispatch(intent(1, 'stars', 'terrace')), {
    id: 1,
    status: 'requested',
    reason: 'route',
  })
  assert.equal(dispatch(intent(2, 'rest', 'rest')).reason, 'route')
  assert.deepEqual(dispatch(intent(3, 'visit', 'terrace', 'birch')), {
    id: 3,
    status: 'skipped',
    reason: 'route-declined',
  })
  assert.equal(dispatch(intent(4, 'visit', 'lounge', 'elm')).reason, 'asset')
  assert.equal(dispatch({ ...intent(5), agent: 'elm' }).reason, 'asset')
  assert.equal(jobs.length, 4)
  assert.deepEqual(jobs[3], { index: 0, action: 'visit', room: 'terrace', targetIndex: 1, id: 3 })
  assert.deepEqual(calls, [])
})

test('gestures are actor-bound observations, never replayed through host actions', () => {
  const { dispatch, gesture, calls } = stage({
    route() {
      assert.fail('not an autonomous action')
    },
  })
  let id = 0
  for (const action of ['pet', 'carry', 'land']) {
    assert.deepEqual(gesture(3, action), { agent: 'dune', action })
    assert.equal(dispatch(intent(id++, action)).status, 'observed')
    assert.equal(dispatch(intent(id++, action, 'terrace')).reason, 'offstage')
  }
  for (const index of [undefined, '0', 1, 2, 4, 5, -1, 0.5]) assert.equal(gesture(index, 'pet'), null)
  assert.equal(gesture(0, 'visit'), null)
  assert.deepEqual(calls, [])
})

test('at most one submission per ordered event even on re-entry or host exception', () => {
  let attempts = 0
  const { dispatch } = stage({
    route(job) {
      attempts++
      assert.equal(dispatch(intent(job.id)).reason, 'stale')
      throw new Error('sensitive host details')
    },
  })
  assert.deepEqual(dispatch(intent(7)), { id: 7, status: 'rejected', reason: 'host-error' })
  assert.equal(dispatch(intent(7)).reason, 'stale')
  assert.equal(dispatch({ ...intent(3), agent: 'dune' }).reason, 'stale')
  assert.equal(attempts, 1)
})
