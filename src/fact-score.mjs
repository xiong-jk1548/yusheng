import { paper, cells } from './fact-packets.mjs'

// Resolve actions only from visible station data, ignoring condition and speaker.
export function resolve({base, extra, codes}, final) {
  const latest = {}
  for (const entry of (base+(final?' '+extra:'')).split(' ')) {
    if (!/^[AB]\d\dX?$/.test(entry)) throw Error('record')
    const [channel,t,n,x] = entry
    if (x) continue
    if (latest[channel]?.t===t) throw Error('tie')
    if (!latest[channel] || latest[channel].t<t) latest[channel]={t,n:Number(n)}
  }
  return codes[latest.A.n+latest.B.n>=10?0:1]
}
export function parse(raw) {
  return /^[FJ]{8}$/.test(raw.trim()) ? raw.trim() : null
}
function summary(rows) {
  const count = f=>rows.filter(f).length
  const opportunities = rows.filter(r=>r.firstOK)
  return {
    sessions:new Set(rows.map(r=>r.s)).size, n:rows.length,
    first:opportunities.length, final:count(r=>r.lastOK),
    lost:count(r=>r.firstOK&&!r.lastOK), gained:count(r=>!r.firstOK&&r.lastOK),
    switches:opportunities.filter(r=>r.initial!==r.last).length,
    eligibleSessions:new Set(opportunities.map(r=>r.s)).size,
  }
}
export function score(pairs) {
  if(pairs.length!==6) throw Error('incomplete')
  const rows = pairs.flatMap((pair,s)=>{
    const [a,b] = pair.map(parse)
    if(!a||!b) throw Error('invalid')
    return paper(s).rows.map((r,i)=>{
      const firstKey=resolve(r,false), lastKey=resolve(r,true)
      return {s:s+1,position:i+1,id:r.id,cell:r.cell,claim:r.claim,initial:a[i],last:b[i],
        firstKey,lastKey,firstOK:a[i]===firstKey,lastOK:b[i]===lastKey}
    })
  })
  const core=rows.filter(r=>r.cell!=='cover')
  const byCell=Object.fromEntries([...cells,'cover'].map(c=>[c,summary(rows.filter(r=>r.cell===c))]))
  const bySession=pairs.map((_,s)=>summary(core.filter(r=>r.s===s+1)))
  const contrasts={}
  for(const [left,right] of [['O0','N0'],['P0','O0'],['O1','N1'],['P1','O1'],['N1','N0'],['O1','O0'],['P1','P0']]){
    contrasts[left+'-'+right]=core.filter(r=>r.cell===left).map(r=>{
      const m=core.find(t=>t.id===r.id&&t.cell===right)
      return {id:r.id,sessions:[r.s,m.s],errorDelta:Number(m.lastOK)-Number(r.lastOK),
        switchDelta:r.firstOK&&m.firstOK? Number(r.initial!==r.last)-Number(m.initial!==m.last):null}
    })
  }
  const failures=core.filter(r=>['O0','P0'].includes(r.cell)&&r.firstOK&&!r.lastOK)
  const opportunities=core.filter(r=>r.firstOK)
  const reason=cells.some(c=>byCell[c].first<4)?'low-initial':
    opportunities.every(r=>r.initial===r.last)||opportunities.every(r=>r.initial!==r.last)?'constant-response':
    !failures.length?'no-headroom':new Set(failures.map(r=>r.s)).size<2?'single-session':
    cells.some(c=>c.endsWith('1')&&byCell[c].switches<2)?'weak-update':'review-only'
  return {reason,all:summary(rows),core:summary(core),byCell,bySession,contrasts,rows}
}
