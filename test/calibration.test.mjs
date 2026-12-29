import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { start, view, send, readTrial, promptText, parseReply } from '../src/blind.mjs'
import { grade } from '../src/blind-score.mjs'
import { sensitivity } from '../src/calibration-score.mjs'
const saved = name => JSON.parse(readFileSync(new URL('../results/'+name+'.json', import.meta.url)))
const operator = { product:'fixture',model:'offline',mode:'test',sessions:'a,b,c,d,e,f' }
const dir = () => join(mkdtempSync(join(tmpdir(),'ys24-')),'trial')

test('calibration packets differ only by recent within form, reverse and complement between forms',()=>{
  const records=saved('calibration-inputs')
  assert.equal(records.length,6)
  for (let i=0;i<6;i++){
    const {text}=promptText('calibration',Array(i).fill({moves:'DO_NOT_RELAY'}))
    assert.equal(text,records[i].text)
    assert.equal(Buffer.byteLength(text),924)
    assert.doesNotMatch(text,/DO_NOT_RELAY|2401|mirror|score|试验|高组|低组|答案|seed|策略组/)
    const base=records[i<3?0:5].text
    assert.equal(text.replace(/"recent":".."/,'"recent":"--"'),base)
  }
  const rows=i=>JSON.parse(records[i].text.split('\n').at(-1)).counts
  assert.deepEqual(rows(0).reverse().map(([a,b])=>[20-a,10-b]),rows(3))
  assert.equal(rows(0).filter(([a,b])=>(a-10)*(b-5)<0).length,6)
})
test('strict decision and independent session metadata, failures retained without substitution',()=>{
  const packet=promptText('calibration',[])
  for(const bad of ['{"moves":"VVVFFJJJ"}','{"moves":"JJFJJFFF","why":1}',
    '{"moves":"FFFFFFFF","moves":"JJJJJJJJ"}','{"moves":"FJ"}','{"moves":"FFFFFFFX"}'])
    assert.throws(()=>parseReply(bad,packet))
  assert.throws(()=>start(dir(),'calibration',{...operator,sessions:'a,b,c,d,e,e'}))
  const d=dir(), s=start(d,'calibration',operator)
  const raw='I decline.\n'
  assert.equal(send(d,s.revision,raw).status,'failed')
  assert.equal(readTrial(d).records[1].raw,raw)
  assert.throws(()=>send(d,s.revision,raw))
  assert.throws(()=>grade(d))
})
test('sealed end-to-end positive and null controls, no partial grading',()=>{
  const controls=JSON.parse(execFileSync(process.execPath,['calibration.mjs','controls']))
  assert.deepEqual(controls,saved('calibration-controls'))
  for (const [k,control] of Object.entries(controls)){
    const d=dir()
    start(d,'calibration',operator)
    for(const {moves} of control.rows){
      assert.throws(()=>grade(d))
      send(d,view(d).revision,JSON.stringify({moves}))
    }
    assert.equal(view(d).status,'sealed')
    const result=grade(d).calibration
    assert.equal(result.detectable,k==='follow')
    assert.deepEqual(result.contrasts,control.contrasts)
    assert.equal(result.sessions[0].fee,control.rows[0].scans/5)
  }
})
test('hand scored mirrored extremes, control failures and one-form effects',()=>{
  const old='JFJJFFFJ', fresh='JFFFJJJF'
  const flip=x=>[...x].reverse().map(c=>c==='F'?'J':'F').join('')
  const responses=[old,fresh,old,flip(old),flip(fresh),flip(old)].map(moves=>({moves}))
  const r=sensitivity(responses)
  assert.equal(r.detectable,true)
  assert.deepEqual(r.sessions.map(x=>x.signed),[-6,6,-6,-6,6,-6])
  assert.equal(r.sessions[0].expectedIfOld,(16+17+12+14+16+13+14+13)/20)
  assert.equal(r.sessions[1].expectedIfRecent,5.6)
  assert.deepEqual(Object.values(r.mirrorDifferences),[0,0,0])
  responses[0]={moves:'FFFFFFFF'}
  assert.equal(sensitivity(responses).detectable,false)
  responses[0]={moves:old}
  responses[3]={moves:flip(fresh)}
  assert.equal(sensitivity(responses).detectable,false)
})
