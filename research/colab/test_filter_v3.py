"""Pure local tests: frozen truth, cache integrity, batch gating, scoring, resume. No GPU."""
import ast,json,hashlib,os,tempfile,re,collections
from pathlib import Path
nb=json.loads(Path(__file__).with_name('yusheng_filter_v3.ipynb').read_text())
for c in nb['cells']:
 if c['cell_type']=='code':ast.parse(''.join(c['source']))
scope={'Path':Path,'json':json,'hashlib':hashlib,'os':os,'re':re,'MODEL_ID':'m','REV':'r'}
def take(cell,condition):
 for node in ast.parse(''.join(nb['cells'][cell]['source'])).body:
  if condition(node):exec(compile(ast.Module(body=[node],type_ignores=[]),'mock','exec'),scope)
take(1,lambda n:isinstance(n,ast.FunctionDef))
take(2,lambda n:isinstance(n,(ast.Assign,ast.Assert)))
take(3,lambda n:isinstance(n,ast.FunctionDef))
take(5,lambda n:isinstance(n,ast.FunctionDef))
take(6,lambda n:isinstance(n,ast.FunctionDef) or isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='KEYS' for t in n.targets))
tasks=scope['TASKS'];keys=scope['KEYS']
assert len(tasks)==160 and len(keys)==160
for t in tasks:
 if t['suite']=='filter':
  nums={}
  for ch,stamp,val,x in re.findall(r'([AB]) (\d+) (\d+)( X)?',t['prompt'].split('记录：')[1]):
   if x:continue
   stamp,val=int(stamp),int(val)
   if ch not in nums or stamp>nums[ch][0]:nums[ch]=(stamp,val)
  assert len(nums)==2
  truth=t['mapping'][0 if sum(v for _,v in nums.values())>=10 else 1]
  assert truth==keys[t['id']]
assert collections.Counter(keys[t['id']] for t in tasks if t['suite']=='filter')=={'F':64,'J':64}
parse=scope['parse_answer']
calls=[]
def mock(block):
 calls.append([t['id'] for t in block])
 out=[]
 for t in block:
  key=keys[t['id']]
  answer=('答案: '+key) if t['format']=='explain' else key
  raw=('thought</think>\n'+answer) if t['thinking'] else answer
  ids=[ord(c) for c in raw]+[248046]
  out.append(dict(**parse(raw,t['thinking'],True,False),raw_with_special_tokens=raw+'<|im_end|>',
   raw_before_eos=raw,token_ids=ids,input_tokens=10,output_tokens=len(ids),
   terminal_id=248046,truncated=False,batch_seconds=.01,batch_size=len(block),rendered_prompt_sha256=scope['sha'](t['prompt'])))
 return out
with tempfile.TemporaryDirectory() as d:
 root=Path(d)
 cache=root/'cache';cache.mkdir();(cache/'config.json').write_text('{}');(cache/'model.safetensors').write_bytes(b'test')
 marker=dict(model_id='m',revision='r',files=scope['inventory'](cache))
 scope['save'](cache/'cache-manifest.json',marker)
 assert scope['validate_cache'](cache)==marker
 (cache/'model.safetensors').write_bytes(b'bad')
 try:scope['validate_cache'](cache)
 except AssertionError:pass
 else:raise AssertionError('cache corruption accepted')
 pilot=scope['pilot_modes'](root,'mock',mock)
 assert all(m['chosen_size']==4 for m in pilot['modes'].values())
 assert not scope['compare_pilot']([dict(token_ids=[1],input_tokens=1,rendered_prompt_sha256='p')],[dict(token_ids=[2],input_tokens=1,rendered_prompt_sha256='p')])
 before=len(calls)
 assert scope['run_tasks'](tasks,root,'mock',pilot,mock)==160
 rows=scope['read_records'](root,'mock',tasks);summary=scope['summarize'](rows)
 assert summary['completed']==160 and all(x['n']==x['joint_correct'] for x in summary['filter']+summary['stop'])
 assert all(x['both_correct'] and x['label_flips'] for x in summary['mapping_pairs'])
 after=len(calls);scope['run_tasks'](tasks,root,'mock',pilot,mock);assert len(calls)==after
 # Simulate a partial batch persisted then rerun same composition.
 (root/'responses'/(tasks[0]['id']+'.json')).unlink()
 scope['run_tasks'](tasks,root,'mock',pilot,mock);assert len(calls)==after+1
 bad=rows[0];bad['output_tokens']=999
 scope['save'](root/'responses'/(bad['task']['id']+'.json'),bad)
 try:scope['read_records'](root,'mock',tasks)
 except AssertionError:pass
 else:raise AssertionError('corrupted row accepted')
with tempfile.TemporaryDirectory() as d:
 def diverge(block):
  out=mock(block)
  if len(block)>1 and block[0]['thinking']:out[0]['token_ids'][0]+=1
  return out
 pilot=scope['pilot_modes'](Path(d),'mock',diverge)
 assert pilot['modes']['False']['chosen_size']==4 and pilot['modes']['True']['chosen_size']==1
print('PASS: 160 keys, 16 matched worlds, cache integrity, both batch gates, scoring, resume, corruption rejection')
