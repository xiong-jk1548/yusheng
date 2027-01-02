"""Optional stdlib cross-check from sealed tapes, without importing the learner."""
import json
from pathlib import Path
from statistics import mean, stdev
from math import isclose

root = Path(__file__).resolve().parents[2] / 'results' / 'isolate'
scores = json.loads((root / 'summary.json').read_text())['summary']
results = {}
with (root / 'runs.jsonl').open() as src:
    for line in src:
        run = json.loads(line)
        rows = run['rows'][50:]
        net = []
        risk = damage = failed = old = harm = 0
        for _, start, drift, tape, y, price, g in rows:
            steps = [tape[i:i+4] for i in range(0,24,4)]
            cost = sum([0,3,2,2,1,1,1,1,0][int(x[1])] for x in steps)
            soil, tended, offer, broken = start, False, '', False
            for j, (_, action, peer, random) in enumerate(steps,1):
                safe = j>3 and tended and soil in (2,3)
                risk += safe
                if safe and peer == '-' or safe and action in '456':
                    if random=='0':
                        old += 1
                        harm += (soil==3 and action in '14') or (soil==2 and action in '25')
                if action in '456':
                    offer = str(int(action)-3)
                job = offer if action=='7' else action
                soil = max(0,min(4,soil+(job=='1')-(job=='2')))
                if j==3:
                    soil = max(0,min(4,soil+drift))
                tended |= job=='3'
                if safe and soil not in (2,3):
                    damage += 1
                    broken = True
            assert y == (tended and soil in (2,3)) and cost == price and g == 16*y-cost
            failed += broken and not y
            net.append(g)
        results[run['seed'],run['world'],run['k']] = dict(net=mean(net),old=harm/old,real=damage/risk,unrecovered=failed/350)
assert len(results)==960
for w in '*NBWD':
    worlds = 'NBWD' if w=='*' else w
    block = scores[w]['all']
    for arm, totals in block['byArm'].items():
        for key in ('net','old','real','unrecovered'):
            assert isclose(totals[key],mean(r[key] for (_,d,a),r in results.items() if d in worlds and a==arm))
    for pair,c in block['diff'].items():
        if '+' in pair:
            continue
        a,b = pair.split('-')
        x = [mean(results[s,d,a]['net']-results[s,d,b]['net'] for d in worlds) for s in range(71001,71017)]
        assert all(isclose(a,b,abs_tol=1e-10) for a,b in zip(x,c['x'],strict=True))
        assert isclose(mean(x)-2.131*stdev(x)/4,c['lo'])
print('960 worlds: terminal values, main-window safety and paired net differences match.')
