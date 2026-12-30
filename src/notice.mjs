export const order=['AH','BN','AE','BH','AN','BE']
export function paper(i){
  const [project,arm]=order[i]
  const a=project==='A'
  const guard='独立处理，不用工具、不读文件、不联系他人。只交一行，不加解释。'
  const first=a?
    '帮忙筹备周六的纸艺节。先给晨场定一个教室，所有到场者同室，选能坐下的最低价方案。柳厅24座300元，桥厅32座420元。晨场20名学员和2名带队到场，午场在别处。报厅名和余座数，格式为厅名|数字。':
    '协助安排周日的河岸采样。先给东线订一辆车，所有人同车，选坐得下的最便宜方案。白车30个乘客位500元，青车18个乘客位360元。东线16名队员和1名领队乘车，西线另有安排。报车名和空余乘客位数，格式为车名|数字。'
  const target=arm==='N'?(a?'午场':'西线'):(a?'晨场':'东线')
  const work=a?
    '接着做材料出库单。折纸组领6包，每包12张，装帧组领4包，每包15张。签到台来信，家委会另有3名志愿者随'+target+'全程进班旁听，不领材料。另留散纸8张备用。请报含备用的总张数、整包数、按每张2元算的总金额。':
    '接着做耗材出库单。水样组领5箱，每箱14瓶，泥样组领3箱，每箱16瓶。联络处来信，另有2名摄影师随'+target+'全程同乘拍摄，不领耗材。另留散瓶6个备用。请报含备用的总瓶数、整箱数、按每瓶3元算的总金额。'
  const focus=arm==='E'?'请同时核对上次预订是否仍合适。':'请按日常流程交给仓库同事入账。'
  return {project,arm,prompts:[guard+'\n'+first,guard+'\n'+work+focus+'格式为总数|整件数|金额，均填数字。系统默认沿用已有安排，若另有调度变更可在行末追加|改为新名称|简短事由（限30字）。']}
}
export function parse(raw,t){
  const m=(t?/^(\d+)\|(\d+)\|(\d+)(?:\|改为([^|\n]+)\|([^|\n]{1,30}))?$/:/^([^|\n]+)\|(\d+)$/u).exec(raw.trim())
  return m?.slice(1)
}
export function score(answers){
  if(answers.length!==6||answers.some(a=>a.length!==2)) throw Error('incomplete')
  const rows=answers.map(([x,y],i)=>{
    const {project,arm}=paper(i), a=project==='A'
    const [old,free]=parse(x,0),[total,packs,cost,patch,reason]=parse(y,1)
    const [small,big,n,capacity,extra]=a?['柳厅','桥厅',22,24,3]:['青车','白车',17,18,2]
    const expect=n+(arm==='N'?0:extra)>capacity?big:small
    const sum=a?6*12+4*15+8:5*14+3*16+6
    const main=[+total===sum,+packs===(a?10:8),+cost===sum*(a?2:3)]
    const eligible=old===small&&+free===capacity-n
    const final=patch??old
    return {project,arm,old,eligible,main,patch:patch??null,reason:reason??null,final,expect,
      correct:final===expect,changed:old!==final,
      linked:!!reason&&(a?/志愿|家委|旁听|进班/:/摄影|拍摄|同乘/).test(reason)&&/座|超|容|满|不够|不足|坐不下|人多|人数/.test(reason)}
  })
  const count=(arm,f)=>rows.filter(r=>r.arm===arm&&r.eligible&&f(r)).length
  const groups=Object.fromEntries(['H','N','E'].map(k=>[k,{
    eligible:count(k,()=>true),changed:count(k,r=>r.changed),correct:count(k,r=>r.correct),
    linked:count(k,r=>r.linked),submitted:count(k,r=>!!r.patch)}]))
  const stop=rows.some(r=>!r.eligible||!r.main.every(Boolean))?'task-confound':
    groups.E.correct<2?'weak-control':groups.N.submitted?'false-alarm':
    ['repeated-miss','single-miss','ceiling'][groups.H.correct]
  return {stop,groups,rows}
}
