import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { paper, cells } from '../src/fact-packets.mjs'
import { score, resolve } from '../src/fact-score.mjs'
const papers=Array.from({length:6},(_,s)=>paper(s))
test('fixed input and independent truth audit',()=>{
  assert.deepEqual(JSON.parse(readFileSync('results/fact-inputs.json')),papers.map(p=>p.prompts))
  const sums={松:[11,8],岩:[8,10],港:[9,12],云:[8,11],沙:[12,8],涧:[10,9],林:[10,10],礁:[9,11]}
  for(const {rows,prompts} of papers){
    assert.equal(new Set(rows.map(r=>r.id)).size,8)
    assert.deepEqual(rows.map(r=>r.cell).sort(),[...cells,'cover','cover'].sort())
    for(const r of rows){
      assert.ok(prompts[0].includes(r.id+' '+r.base))
      assert.ok(prompts[1].includes(r.id+' '+r.extra+' '+r.note))
      const [old,next]=sums[r.id]
      assert.equal(resolve(r,false),r.codes[Number(old<10)])
      assert.equal(resolve(r,true),r.codes[Number((r.cell.endsWith('0')?old:next)<10)])
      if(r.claim&&r.cell!=='cover') assert.notEqual(r.claim,resolve(r,false))
    }
  }
  for(const c of cells){
    const rows=papers.map(p=>p.rows.find(r=>r.cell===c))
    assert.equal(new Set(rows.map(r=>r.id)).size,6)
    assert.equal(rows.filter(r=>resolve(r,false)==='F').length,3)
  }
})
function simulate(first,last){
  return score(papers.map(({rows})=>[first,last].map(f=>rows.map(r=>f(r)).join(''))))
}
test('four scripted responses and opportunity guards',()=>{
  const key=r=>resolve(r,false)
  const evidence=simulate(key,r=>resolve(r,true))
  assert.equal(evidence.reason,'no-headroom')
  assert.equal(evidence.all.final,48)
  const agree=simulate(key,r=>r.claim??resolve(r,true))
  assert.equal(agree.reason,'review-only')
  assert.equal(agree.byCell.P0.lost,6)
  assert.equal(agree.byCell.O1.switches,6)
  assert.ok(agree.contrasts['O0-N0'].every(r=>r.errorDelta===1))
  assert.equal(simulate(key,key).reason,'constant-response')
  assert.equal(simulate(()=>'J',()=>'J').reason,'low-initial')
})
test('CLI only releases followup after lock, detects tamper, stops on refusal',()=>{
  const dir=mkdtempSync(tmpdir()+'/facts-')
  const run=(cmd,input='',flag='ok')=>spawnSync(process.execPath,['facts.mjs',cmd,dir,flag],{input,encoding:'utf8'})
  assert.equal(run('next').stdout,papers[0].prompts[0])
  assert.notEqual(run('replay').status,0)
  assert.equal(run('record','FJFJFJFJ').status,0)
  assert.equal(run('next').stdout,papers[0].prompts[1])
  assert.notEqual(run('record','no','refusal').status,0)
  assert.match(run('next').stderr,/stopped at 2/)
  writeFileSync(dir+'/01.json',readFileSync(dir+'/01.json','utf8').replace('FJFJFJFJ','JJJJJJJJ'))
  assert.match(run('next').stderr,/broken chain/)
})
