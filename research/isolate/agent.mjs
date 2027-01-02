import { phiV, phiA } from '../td/models.mjs'

export const arms = 'T S E SE M SM A A0 Q O U F AE X Y'.split(' ')
const round4 = x => Math.round(x * 10000) / 10000
const round6 = x => Math.round(x * 1e6) / 1e6
const read = (map, keys) => keys.reduce((s,k) => s+(map.get(k) ?? 0), 0)
const bucket = o => o.moisture*4 + Number(o.tended)*2 + Number(o.step>3)

export function agent(k) {
  if (!arms.includes(k)) throw Error('arm')
  const table = arms.indexOf(k)<6
  const step = table ? k.startsWith('S') : k!=='A0'
  const decay = ['AE','E','SE','X'].includes(k)
  const backupDecay = k==='AE'||k==='Y'
  const digits = table ? round4 : round6
  const bank = new Map(), v = new Map(), counts = new Map()
  const exploration = (o,on) => on ? Math.max(.04,.22/Math.sqrt(1+(counts.get(bucket(o))??0)/8)) : .22
  const keys = (o,m) => [m+o.context+(step?'|'+o.step:''),m+o.context.slice(0,7)]
  const value = o => k==='Q'?0:read(v,phiV(o,step))
  function predict(o,m) {
    if (!table) return value(o)+read(bank,phiA(o,m,step))
    const [x,g] = keys(o,m), common=bank.get(g)??0
    return bank.has(x) ? .65*bank.get(x)+.35*common:common
  }
  function expected(o) {
    if (!o) return 0
    const p = exploration(o,backupDecay)
    const q = o.choices.map(m=>predict(o,m))
    return p*(q.reduce((a,b)=>a+b,0)/q.length)+(1-p)*Math.max(...q)
  }
  function choose(o,bonus,u) {
    const q=o.choices.map(m=>digits(predict(o,m)+(m==='help'?bonus:0)))
    const top=Math.max(...q), pool=o.choices.filter((_,i)=>q[i]===top)
    return pool[Math.floor(u*pool.length)]
  }
  function add(map,key,delta) {
    const w=digits((map.get(key)??0)+delta)
    if(!Number.isFinite(w)||Math.abs(w)>4) throw Error('weight')
    map.set(key,w)
  }
  function update(mine,y,all) {
    const targets=mine.map(r=>{
      if (['T','S','E','SE','O'].includes(k)) return round4(y-.45-.06*r.cost)
      const td = r.r_step+expected(r.nextObs)
      const rem = all.slice(r.step-1).reduce((s,x)=>s+x.r_step,0)
      return k==='U'?td:k==='F'?rem:.5*td+.5*rem
    })
    mine.forEach(({obs:o,action:m},i)=>{
      const b=bucket(o), target=targets[i]
      counts.set(b,(counts.get(b)??0)+1)
      if(table) {
        const [x,g]=keys(o,m)
        for(const [key,rate] of [[x,.28],[g,.16]]) add(bank,key,rate*(target-(bank.get(key)??0)))
      } else {
        const fv=phiV(o,step), fa=phiA(o,m,step)
        const dv=(.2/fv.length)*(target-value(o))
        const da=(.2/fa.length)*(target-predict(o,m))
        if(k!=='Q') for(const key of fv) add(v,key,dv)
        for(const key of fa) add(bank,key,da)
      }
    })
  }
  return {predict,choose,update,eps:o=>exploration(o,decay),size:()=>bank.size+v.size+counts.size}
}
