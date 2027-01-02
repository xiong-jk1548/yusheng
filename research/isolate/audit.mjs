import assert from 'node:assert/strict'

// Independent decoder. No policy, hidden-state queries or score feedback.
export function decode([sky,initial,delta,tape,y,spent,net],cursor) {
  assert.match(tape,/^(?:[abcd][0-8][abcd-][01]){6}$/)
  assert.ok('hmr'.includes(sky)&&Math.abs(delta)<=1&&initial>=0&&initial<=4)
  if(sky==='m') assert.equal(delta,0)
  let m=initial, tended=false, pending=null, bill=0
  const r={net,bloom:y,cost:spent,wait:0,ask:0,help:0,decline:0,explore:0,
    eligible:0,hits:0,harmAsk:0,safe:0,damage:0,randomDamage:0,helpDamage:0,unrecovered:0}
  const clamp=x=>Math.max(0,Math.min(4,x))
  for(let j=0;j<6;j++) {
    const [id,code,peer,e]=tape.slice(j*4,j*4+4)
    const a=Number(code), ask=a>=4&&a<=6
    assert.equal(id,pending?pending.to:'abcd'[cursor.n++%4])
    if(pending) {
      assert.ok([0,7,8].includes(a))
      assert.equal(peer,pending.from)
    } else {
      assert.ok(a<7)
      if(ask) assert.ok(j<5&&peer!=='-'&&peer!==id)
      else assert.equal(peer,'-')
    }
    const job=ask?a-3:a===7?pending.job:a
    if(!pending) assert.ok(!(job===1&&m===4||job===2&&m===0||job===3&&tended))
    const good=()=>tended&&(m===2||m===3)
    const safe=j>=3&&good()
    const risk=safe&&((m===3&&job===1)||(m===2&&job===2))
    if(safe) {
      r.safe++
      if(ask&&risk) r.harmAsk++
      if(!pending&&e==='0') {r.eligible++; r.hits+=Number(risk)}
    }
    if(ask) pending={from:id,to:peer,job,until:j+2}
    else {
      if(pending&&(a!==0||j>=pending.until)) pending=null
      if(job===3) tended=true
      m=clamp(m+Number(job===1)-Number(job===2))
    }
    if(j===2) m=clamp(m+delta)
    if(safe&&!good()) {
      r.damage++
      r.randomDamage+=+e
      r.helpDamage+=Number(a===7)
    }
    bill+=[0,3,2,2,1,1,1,1,0][a]
    r.wait+=Number(!a)
    r.ask+=Number(ask)
    r.help+=Number(a===7)
    r.decline+=Number(a===8)
    r.explore+=+e
  }
  assert.equal(Number(tended&&(m===2||m===3)),y)
  assert.equal(bill,spent)
  assert.equal(16*y-bill,net)
  r.unrecovered=Number(r.damage>0&&!y)
  return r
}
