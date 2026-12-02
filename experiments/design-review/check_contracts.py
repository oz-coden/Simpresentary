"""Check normative design examples, not a Simpresentary runtime implementation.

This intentionally omits graphs, state transitions, event execution, rendering,
networking and project loading. Future product tests must consume the same data.
"""
from pathlib import Path
from fractions import Fraction
import copy
import json
import math

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / 'docs/validation/fixtures'

class ContractError(Exception):
    pass

def finite(x):
    if not math.isfinite(x):
        raise ContractError('number.nonfinite')
    return x

def key(item):
    return (item['priority'], item['startOrdinal'], item['uid'], item['trackIndex'])

def composition(case):
    prop = case['property']
    items = case['contributions']
    supported = {'x', 'y', 'width', 'height', 'scaleX', 'scaleY', 'rotationDeg', 'opacity', 'pathProgress', 'zoom'}
    if prop not in supported and any(i['mode'] != 'Replace' for i in items):
        raise ContractError('composition.unsupported')
    ordered = sorted(items, key=key)
    replaces = [i for i in ordered if i['mode'] == 'Replace']
    rv = finite(float(replaces[-1]['value'] if replaces else case['base']))
    value = rv
    for mode in ('Add', 'Multiply'):
        for i in ordered:
            if i['mode'] == mode:
                value = finite(value + i['value'] if mode == 'Add' else value * i['value'])
    if prop in ('opacity', 'pathProgress'):
        value = min(1, max(0, value))
    elif prop in ('zoom', 'width', 'height') and value <= 0:
        raise ContractError('property.constraint')
    elif prop == 'zoom' and not .01 <= value <= 100:
        raise ContractError('property.constraint')
    out = {'value':value, 'replaceValue':rv}
    if 'retarget' in case:
        rt = case['retarget']
        own = next((i for i in items if i['uid'] == rt['uid']), None)
        capture = rv if rt['mode'] == 'Replace' else own['value'] if own else (0 if rt['mode']=='Add' else 1)
        next_case = copy.deepcopy(case)
        del next_case['retarget']
        if own:
            next_case['contributions'] = [dict(i, value=capture) if i['uid']==own['uid'] else i for i in items]
        else:
            next_case['contributions'].append({'mode':rt['mode'],'value':capture,'priority':0,'startOrdinal':100,'uid':'new','trackIndex':0})
        out.update(capture=capture, afterStart=composition(next_case)['value'])
    return out

def deadline(remaining, rate, paused=False):
    if remaining is None or paused or rate[0] == 0 or remaining <= 0:
        return None
    return math.ceil(Fraction(remaining) / abs(Fraction(*rate)))

def playback(case):
    kind = case['kind']
    if kind == 'deadline':
        return {'dueInUs':deadline(case['remainingTravelUs'], case['rate'], case['paused'])}
    if kind == 'travel':
        # Paused intervals contribute no Content-local travel.
        u = sum(case['activeIntervalsUs']) * abs(Fraction(*case['rate']))
        return {'lifeTravelUs':float(u), 'value':float(u / 10)}
    if kind == 'speedChange':
        step=case['advanceUs']*abs(Fraction(*case['newRate']))
        sample=case['sampleAnchorUs']+step; life=case['lifeAnchorUs']+step
        return {'sampleUs':float(sample),'lifeTravelUs':float(life),'value':float(sample/10),
                'dueInUs':deadline(1000-life,case['newRate'])}
    if kind == 'signChange':
        d=case['durationUs']; anchor=d-case['oldSampleUs']; step=case['advanceUs']
        return {'sampleAnchorUs':anchor, 'lifeTravelUs':case['oldLifeUs']+step,
                'value':(d-anchor-step)*100/d}
    d = case['definition']; duration=d['durationUs']; gap=d['gapUs']; period=duration+gap
    elapsed=case['atUs']-d['delayUs']
    if elapsed < 0:
        return {'value':d['base']}
    u=elapsed*abs(Fraction(*d['rate']))
    span=None if d['count'] is None else d['count']*period-gap
    completed=span is not None and u>=span
    if completed and d['fill']=='restore':
        return {'value':d['base']}
    if completed: u=Fraction(span)
    q=u+d['phaseUs']; cycle=q//period; rem=q-cycle*period
    if completed and rem==0:
        cycle-=1; rem=duration
    pos=min(rem,duration)
    reverse=(d['direction']=='reverse') ^ (d['rate'][0]<0) ^ (d['alternate'] and cycle%2==1)
    if reverse: pos=duration-pos
    return {'value':float(pos*100/duration)}

def restoration(case):
    s=case['saved']; k=case['current']
    if not s or not case['targetExists'] or not case['ownerExists']:
        return {'source':'drop'}
    same=k is not None and k['uid']==s['uid']
    if same and any(k[f]!=s[f] for f in ('definitionHash','targetUid','ownerUid')):
        raise ContractError('snapshot.identity')
    policy=case['policy'] or ('continue' if case['scope']=='Session' else 'restore')
    usable=same and k['status']!='stopped'
    if policy=='continue' and usable:
        out=copy.deepcopy(k); source='current'
    elif policy=='restart':
        out=copy.deepcopy(s); initial=case['definitionInitial']; source='restart'
        out.update(positionUs=initial['phaseUs'],phaseUs=initial['phaseUs'],lifeTravelUs=0,
                   rate=initial['rate'],direction=initial['direction'],status='active',completed=False)
    else:
        out=copy.deepcopy(s); source='saved-fallback' if policy=='continue' else 'saved'
    out['startOrdinal']=s['startOrdinal']
    remaining=None if out['spanUs'] is None else out['spanUs']-out['lifeTravelUs']
    due=deadline(remaining,out['rate'],out['paused']) if out['status']=='active' else None
    out.update(source=source,dueInUs=due,emitComplete=False,generationChanged=True)
    return out

def visuals(case):
    i=case['input']; mode=i['mode']
    if mode=='Custom' and not i['templateValid']:
        raise ContractError('visual.template')
    valid=all(i[k] for k in ('finite','pure','sameTargets','endpointsMatch','tracePresent'))
    effective='Instant' if (mode=='Reverse' and not valid) or (mode=='Custom' and not i.get('runtimeReady',True)) else mode
    out={'effective':effective,'logicalCommit':'immediate','emitLogicalComplete':False,
         'oldCancelled':i['interrupted'],'operationQueued':False,
         'logicalAnimationCompletion':'normal-scheduler'}
    if effective!=mode: out['diagnostic']='restore.visual-fallback'
    return out

def events(case):
    i=case['input']; k=case['kind']
    if k=='order':
        return {'labels':[e['label'] for e in sorted(i, key=lambda e:(e['timeUs'],e['phase'],e['ordinal']))]}
    if k=='sessionTimer': return {'dueUs':i['nowT']+i['savedDueT']-i['savedT']}
    if k=='contentTimer': return {'dueUs':i['savedDueC']}
    if k=='delivery': return {'accepted':i['epoch']==i['currentEpoch'] and i['generation']==i['currentGeneration']}
    if k=='exactRestore': return copy.deepcopy(i['snapshot'])
    raise AssertionError(k)

checks=[]; errors=[]; ids=set(); assertions=0
for name, evaluator in [('animation-composition.json',composition),('animation-playback.json',playback),
                        ('animation-restoration.json',restoration),('restore-visuals.json',visuals),('event-contracts.json',events)]:
    fixture=json.loads((FIXTURES/name).read_text())
    assert fixture['fixtureVersion']==1
    for c in fixture['cases']:
        assert c['id'] not in ids, c['id']; ids.add(c['id'])
        try: actual=evaluator(c)
        except ContractError as e: actual={'error':str(e)}
        for field, expected in c['expected'].items():
            assertions+=1
            value=actual.get(field,'<missing>')
            good=math.isclose(value,expected,rel_tol=1e-12,abs_tol=1e-15) if type(value) in (int,float) and type(expected) in (int,float) else value==expected
            if not good: errors.append({'case':c['id'],'field':field,'expected':expected,'actual':value})
        checks.append(c['id'])
report={'kind':'design-reference-fixture-check-not-product-tests','cases':len(checks),'assertions':assertions,
        'groups':5,'errors':errors,'limitations':['Arithmetic and selection examples only','No product runtime, state machine, renderer, browser or LAN exercised']}
print(json.dumps(report,ensure_ascii=False,indent=2))
raise SystemExit(bool(errors))
