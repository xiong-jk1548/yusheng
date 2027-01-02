"""Offline test: mock generation, verify saved/resumed rows and scoring. No model/network."""
import json,ast,hashlib,os,tempfile
from pathlib import Path
p=Path(__file__).with_name('yusheng_ladder_v2.ipynb')
cells=json.loads(p.read_text())['cells']
src=lambda i: ''.join(cells[i]['source'])
for c in cells:
 if c['cell_type']=='code': ast.parse(''.join(c['source']))
# Evaluate only selected pure data / definitions in the notebook; skip setup, actual model calls and export.
scope={'Path':Path,'json':json,'hashlib':hashlib,'os':os}
def defs(i,keep):
 for node in ast.parse(src(i)).body:
  if keep(node): exec(compile(ast.Module(body=[node],type_ignores=[]),'offline_notebook','exec'),scope)
defs(1,lambda n:isinstance(n,ast.FunctionDef) and n.name in ('sha','save'))
defs(2,lambda n:isinstance(n,(ast.Assign,ast.Assert)))
defs(4,lambda n:isinstance(n,ast.FunctionDef))
defs(5,lambda n:isinstance(n,ast.FunctionDef) or isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='KEYS' for t in n.targets))
assert scope['EXPECTED']==28 and len(scope['SCHEDULE'])==24
parse=scope['parse_answer']
assert parse('J',False,True,False)['final']=='J'
assert parse('思考</think>\nJ',True,True,False)['final']=='\nJ'
assert not parse('思考',True,True,False)['usable']
assert not parse('J',False,False,True)['usable']
assert parse('<think>x</think>J',False,True,False)['protocol']=='unexpected_thought'
# verify L5 is really four lines, not literal backslash-n, and no expected keys or facts leak outside prompts
assert scope['TASKS'][8]['prompts'][0].count('\n')==4
assert all(set(t)=={'id','level','prompts'} for t in scope['TASKS'])
calls=[]
def mock(messages,mode):
 t,turn=current(messages)
 ans=scope['KEYS'][t['id']][turn-1]
 raw=('think</think>\n'+ans if mode else ans)
 calls.append((t['id'],turn,mode))
 return dict(**parse(raw,mode,True,False),raw_with_special_tokens=raw+'<|im_end|>',
             raw_before_eos=raw,token_ids=[1,248046],input_tokens=10,output_tokens=2,
             terminal_id=248046,truncated=False,elapsed_seconds=0.1)
def current(messages):
 first=messages[0]['content']
 matches=[t for t in scope['TASKS'] if t['prompts'][0]==first]
 assert len(matches)==1
 turn=sum(m['role']=='user' for m in messages)
 return matches[0],turn
with tempfile.TemporaryDirectory() as d:
 root=Path(d)
 run,read,evaluate=scope['run_tasks'],scope['read_records'],scope['evaluate']
 assert run(scope['SCHEDULE'],root,'mock',mock)==28 and len(calls)==28
 rows=read(root,scope['SCHEDULE'],'mock')
 summary=evaluate(rows)
 assert summary['completed']==28 and all(v['complete_sessions']==12 and v['normalized']==14 for v in summary['modes'].values())
 for r in rows:
  if r['turn']==2:
   assert len(r['messages'])==3 and r['messages'][1]['role']=='assistant'
   assert r['messages'][1]['content'].strip()==scope['KEYS'][r['case']][0]
  else: assert len(r['messages'])==1
 assert run(scope['SCHEDULE'],root,'mock',mock)==28 and len(calls)==28
 bad=rows[0].copy();bad['final']='oops';scope['save'](root/'responses'/(bad['id']+'.json'),bad)
 try: read(root,scope['SCHEDULE'],'mock')
 except AssertionError: pass
 else: raise AssertionError('corruption undetected')
print('PASS: syntax, count, boundaries, format, score, history, resume and integrity')
