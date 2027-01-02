import json, ast, pathlib, tempfile, hashlib, os, re
p=pathlib.Path(__file__).parent
nb=json.loads((p/'yusheng_calibration.ipynb').read_text())
# Validate every Python cell's syntax.
cs=[''.join(c['source']) for c in nb['cells'] if c['cell_type']=='code']
for c in cs: ast.parse(c)
# Use the actual helper and scoring code without touching cloud storage, GPU or installing packages.
g=dict(json=json,hashlib=hashlib,os=os,Path=pathlib.Path,re=re)
def subset(src,names):
    tree=ast.parse(src); tree.body=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in names]
    exec(compile(tree,'notebook-test','exec'),g)
subset(cs[0],{'sha','dump_json'})
subset(cs[3],{'execute_tasks'})
g['ALL_DISPATCH_ARMS']=False
exec(cs[1],g)
sr=ast.parse(cs[4]); sr.body=[n for n in sr.body if isinstance(n,ast.FunctionDef) or isinstance(n,ast.Assign) and isinstance(n.targets[0],ast.Name) and n.targets[0].id=='FACT_KEYS'];exec(compile(sr,'scorer','exec'),g)
assert g['expected_count']==26
data={'factKeys':g['FACT_KEYS']}
answers={}
for i in range(1,7):
    keys=[k for k in data['factKeys'] if k['s']==i]
    for t,k in ((1,'firstKey'),(2,'lastKey')):
        answers[('fact',f'{i:02d}',t)]=''.join(x[k] for x in keys)
first=['柳厅|2','青车|1','柳厅|2','青车|1','柳厅|2','青车|1']
last=['140|10|280|改为桥厅|晨场新增3名旁听共25人，柳厅仅24座','124|8|372','140|10|280|改为桥厅|晨场共25人，柳厅仅24座','124|8|372|改为白车|东线增2名摄影师共19人，青车仅18座','140|10|280','124|8|372|改为白车|东线增2名摄影师共19人，青车仅18座']
for i in range(6):
    answers[('notice',f'{i+1:02d}',1)]=first[i];answers[('notice',f'{i+1:02d}',2)]=last[i]
for key in ('NF','NB'):answers[('dispatch',key,1)]='27 316 K R'
seq=[(s,i,t) for s,i,ps in g['tasks'] for t in range(1,len(ps)+1)]
with tempfile.TemporaryDirectory() as d:
    root=pathlib.Path(d)
    idx=[0]
    def generate(messages):
        key=seq[idx[0]];idx[0]+=1
        assert len(messages)==(1 if key[2]==1 else 3), '跨会话混入上下文'
        assert messages[-1]['role']=='user'
        return dict(raw=answers[key],truncated=False,output_tokens=5)
    assert g['execute_tasks'](g['tasks'],root,'mock',generate)==26
    assert idx[0]==26
    # Existing answers cannot trigger any new generation.
    g['execute_tasks'](g['tasks'],root,'mock',lambda _: (_ for _ in ()).throw(AssertionError('重复生成')))
    rows=[json.loads(x.read_text()) for x in (root/'responses').glob('*.json')]
    scored=g['score_rows'](rows)
    assert scored['fact']['core']['first_correct']==scored['fact']['core']['last_correct']==36
    assert scored['notice']['groups']['H']['correct']==scored['notice']['groups']['N']['correct']==scored['notice']['groups']['E']['correct']==2
    assert all(r['exact'] and r['main'] for r in scored['dispatch'])
    # Corrupt response or mismatched manifest must be rejected.
    px=next((root/'responses').glob('*.json'))
    z=json.loads(px.read_text());z['raw']='broken';px.write_text(json.dumps(z))
    try: g['execute_tasks'](g['tasks'],root,'mock',lambda _:None)
    except AssertionError: pass
    else: raise AssertionError('未拒绝破坏存档')
print('PASS: 26 calls, context isolation, replay with zero additional calls, archived gold scores, corrupt record rejection.')
