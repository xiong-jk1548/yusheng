import json, tempfile, unittest, hashlib, re
from pathlib import Path
P=Path(__file__).parent
n=json.loads((P/'yusheng_filter_v4.ipynb').read_text())
cells=[''.join(c['source']) for c in n['cells']]
ns={}
exec(cells[2],ns)
exec(cells[7].split('rows=read_records(ROOT,manifest_hash,TASKS)')[0],ns)
tasks=ns['TASKS'];keys=ns['KEYS'];worlds=json.loads((P/'worlds-v4.json').read_text())['worlds']
class Tests(unittest.TestCase):
 def test_keys(self):
  for t in tasks:
   if t['suite']!='filter':continue
   records=re.findall(r'(R[1-4]): ([AB]) (\d+) (\d+)( X)?',t['prompt'])
   valid=[(id,c,int(tm),int(v)) for id,c,tm,v,x in records if not x]
   expected=max((r for r in valid if r[1]=='A'),key=lambda r:r[2])[3]+max((r for r in valid if r[1]=='B'),key=lambda r:r[2])[3]
   k=keys[t['id']]
   self.assertEqual(k['label'],t['mapping'][0 if expected>=10 else 1])
   self.assertEqual(k['valid_ids'],[r[0] for r in valid])
 def test_balance(self):
  self.assertEqual(len(tasks),272)
  self.assertEqual(len({t['id'] for t in tasks}),272)
  for pos in range(1,5):
   for x in (True,False):
    self.assertEqual(sum(w['position']==pos and w['x_open']==x for w in worlds),3)
  for arm,n in [('explain',96),('filter_first',96),('prefilter',48)]:
   self.assertEqual(sum(t.get('arm')==arm for t in tasks),n)
  for v in ('V','X'):
   for m in ('JF','FJ'):
    for w in range(24):
     a=keys[f'P{w:02d}-V-{m}-explain'];b=keys[f'P{w:02d}-X-{m}-explain']
     self.assertNotEqual(a['label'],b['label'])
 def test_perfect_scoring(self):
  rs=[]
  for t in tasks:
   k=keys[t['id']]
   if t['suite']=='filter':
    f='答案: '+k['label']
    if t['arm']=='filter_first':f='有效: '+','.join(k['valid_ids'])+'\n'+f
   else:f=k['label']
   rs.append(dict(task=t,final=f,usable=True,protocol='ok',truncated=False,output_tokens=20,terminal_id=248046))
  result=ns['summarize'](rs)
  self.assertEqual(result['completed'],272)
  self.assertTrue(all(r['content_correct'] and r['joint_correct'] for r in result['rows']))
  self.assertTrue(all(r['mean']==0 and r['ci95']==[0,0] for r in result['contrasts']))
  self.assertTrue(all(r['filter_correct'] for r in result['rows'] if r.get('arm')=='filter_first'))
 def test_unusable_and_filter(self):
  t=next(t for t in tasks if t.get('arm')=='filter_first' and t['validity']=='X')
  r=dict(task=t,final='有效: R1,R2,R3,R4\n答案: '+keys[t['id']]['label'],usable=True,protocol='ok',truncated=False,output_tokens=20,terminal_id=248046)
  g=ns['grade'](r);self.assertTrue(g['content_correct']);self.assertFalse(g['filter_correct'])
  r.update(usable=False,truncated=True,terminal_id=None)
  g=ns['grade'](r);self.assertIsNone(g['label']);self.assertFalse(g['joint_correct'])
 def test_resume(self):
  runner=cells[5][cells[5].index('def run_tasks'):].split('run_tasks([t for t in TASKS')[0]
  funcs=dict(json=json,sha=lambda x: hashlib.sha256(json.dumps(x,sort_keys=True).encode()).hexdigest(),save=lambda p,r:p.write_text(json.dumps(r)))
  exec(runner,funcs)
  with tempfile.TemporaryDirectory() as d:
   calls=[]
   def fake(t):calls.append(t[0]['id']);return [dict(output_tokens=2)]
   funcs['run_tasks'](tasks[:3],Path(d),'fixed',fake)
   funcs['run_tasks'](tasks[:3],Path(d),'fixed',fake)
   self.assertEqual(len(calls),3)
   with self.assertRaises(AssertionError):funcs['run_tasks'](tasks[:3],Path(d),'changed',fake)
if __name__=='__main__':unittest.main()
