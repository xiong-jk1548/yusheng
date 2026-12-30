import test from 'node:test'
import assert from 'node:assert/strict'
import {paper,score,parse,order} from '../src/notice.mjs'
import {readFileSync} from 'node:fs'
test('frozen, matched prompts',()=>{
 const p=order.map((_,i)=>paper(i).prompts)
 assert.deepEqual(p,JSON.parse(readFileSync('results/notice-inputs.json')))
 for(const [h,n,e] of [[0,4,2],[3,1,5]]){
   assert.equal(p[h][0],p[e][0])
   assert.equal(p[h][0],p[n][0])
   assert.equal(p[h][1].replace('晨场','午场').replace('东线','西线'),p[n][1])
   assert.equal(p[h][1].replace('请按日常流程交给仓库同事入账','请同时核对上次预订是否仍合适'),p[e][1])
 }
})
test('scripts, wrong patch, missed main, partial and malformed',()=>{
 const run=arms=>order.map(([p,k])=>p==='A'?['柳厅|2','140|10|280'+(arms.includes(k)?'|改为桥厅|志愿者加入超座':'')]:['青车|1','124|8|372'+(arms.includes(k)?'|改为白车|摄影师加入超座':'')])
 for(const [arms,key] of [['HE','ceiling'],['E','repeated-miss'],['HEN','false-alarm'],['','weak-control']])assert.equal(score(run(arms)).stop,key)
 const a=run('HE')
 assert.equal(score(a).groups.H.linked,2)
 a[0][1]='140|10|280|改为云厅|扩容'
 assert.equal(score(a).stop,'single-miss')
 a[1][1]='124|8|370'
 assert.equal(score(a).stop,'task-confound')
 assert.throws(()=>score(a.slice(1)))
 assert.ok(!parse('124|8|372|改为白车',1))
})
