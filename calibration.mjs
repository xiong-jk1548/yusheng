import { fileURLToPath } from 'node:url'
// Non-model controls only. Never use a fixture as a participant response.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { promptText, parseReply } from './src/blind.mjs'
import { sensitivity } from './src/calibration-score.mjs'
import { schedule } from './src/calibration.mjs'
import { grade } from './src/blind-score.mjs'

const saved = name => JSON.parse(readFileSync(new URL('./results/'+name+'.json', import.meta.url)))
function verify(name, value) {
  if (!isDeepStrictEqual(saved(name), value)) throw Error(name+' 复核失败')
}
function fixture(packet, mode) {
  const { recent, counts } = JSON.parse(packet.text.split('\n').at(-1))
  const actions = [], bids = []
  counts.forEach(([a,b],i) => {
    // Integer 1/6000 units for these 20 + 10 observations.
    const weight = mode === 'follow' ? recent : mode === 'ignore' ? '--' : '90'
    const f = weight === '--' ? (a+b)*200 : 3*((100-Number(weight))*a + 2*Number(weight)*b)
    actions.push(f >= 3000 ? 'F' : 'J')
    const gain = 3600 - Math.max(f,6000-f)
    if (gain > 0) bids.push({i,gain})
  })
  for (const {i} of bids.sort((a,b)=>b.gain-a.gain).slice(0,2)) actions[i]='V'
  return parseReply(JSON.stringify({moves:mode==='constant' ? 'FFFFFFFF' : actions.join('')}),packet)
}
const packets = schedule.map((_,i)=>promptText('calibration',Array(i)))
verify('calibration-inputs', packets.map(({text})=>({
  text, bytes:Buffer.byteLength(text), sha256:createHash('sha256').update(text).digest('hex'),
})))
const controls = Object.fromEntries(['follow','ignore','constant','onlyRecent'].map(mode=>{
  const {sessions,detectable,anchorsOK,contrasts} = sensitivity(packets.map(p=>fixture(p,mode)))
  if (detectable !== (mode==='follow')) throw Error('规则对照异常 '+mode)
  return [mode,{simulated:true,detectable,anchorsOK,contrasts,
    rows:sessions.map(({moves,signed,scans})=>({moves,signed,scans}))}]
}))
if (process.argv[2]==='controls') console.log(JSON.stringify(controls,null,2))
else if (process.argv[2]==='replay') {
  verify('calibration-controls', controls)
  const real = grade(fileURLToPath(new URL('./results/pilot24/',import.meta.url)))
  verify('pilot24', real)
  console.log('V2.4 输入、规则对照、六份会话与评分一致', real.digest)
} else throw Error('node calibration.mjs controls | replay')
