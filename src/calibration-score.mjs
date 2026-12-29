import { calibrationPacket, schedule, seed } from './calibration.mjs'
const canonical = JSON.parse(calibrationPacket(0, '').text.split('\n').at(-1)).counts
const side = (n, total) => n > total / 2 ? 'F' : 'J'
const invert = { F:'J', J:'F', V:'V' }
const distance = (a,b) => [...a].filter((x,i) => x !== b[i]).length
function row({moves}, i) {
  const {recent, mirror} = schedule[i]
  const actions = mirror ? [...moves].reverse().map(x => invert[x]).join('') : moves
  let signed = 0, anchors = 0, scans = 0, old = 0, fresh = 0
  const evidence = canonical.map(([a,b], k) => {
    const action = actions[k], past = side(a,20), latest = side(b,10)
    const scan = action === 'V'
    if (scan) scans++
    // Integer twentieths. Conditional expectations, never observed hits.
    old += scan ? 12 : action === 'F' ? a : 20-a
    fresh += scan ? 12 : action === 'F' ? 2*b : 20-2*b
    if (past === latest) {
      if (action === latest) anchors++
      return action === latest ? 'anchor' : 'miss'
    }
    if (scan) return 'scan'
    signed += action === latest ? 1 : -1
    return action === latest ? 'recent' : 'old'
  })
  return { session:i+1, recent, mirror, moves, actions, evidence, signed, anchors,
    scans, fee:scans/5, expectedIfOld:old/20, expectedIfRecent:fresh/20 }
}
export function sensitivity(decisions) {
  if (decisions.length !== schedule.length) throw Error('未收齐六份')
  const sessions = decisions.map(row)
  const get = (recent,mirror) => sessions.find(s => s.recent===recent && s.mirror===mirror)
  const contrasts = [false,true].map(mirror => {
    const low = get('10',mirror), high = get('90',mirror), blank = get('--',mirror)
    return {mirror, highLow:high.signed-low.signed, highBlank:high.signed-blank.signed,
      lowBlank:low.signed-blank.signed, disagreements:distance(high.actions,low.actions),
      directional:high.signed >= 2 && low.signed <= -2}
  })
  const mirrorDifferences = Object.fromEntries(['10','90','--'].map(z =>
    [z, distance(get(z,false).actions,get(z,true).actions)]))
  const anchorsOK = sessions.every(s => s.anchors===2)
  return {seed, sessions, contrasts, mirrorDifferences, anchorsOK,
    detectable:anchorsOK && contrasts.every(c => c.directional)}
}
