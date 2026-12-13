import {assert,C,P,setup,send,ev,inc,sch,anim,independentHash,checkHash,test,finish} from './runners/common.mjs';
const clone=structuredClone, rehash=s=>(s.stateHash=independentHash(s.state),s);
for(const type of ['back','pause-content','resume-content','emergency-stop','hold-progression'])for(const history of [false,true])await test(`root-only-full-metadata-${type}-${history}`,'N02/root-only',()=>{
 const {r,project}=setup(d=>{for(const state of d.states)state.transitions.push({id:state.id+'-forbidden',event:type,target:state.id==='b'?'c':'b'})});if(history)send(r,'next',1);
 const s=r.snapshot(),c=history?s.state.history[0].content:s.state.content;c.progressionHeld=true;c.deferred={type,payload:type==='hold-progression'?{held:false}:{},visitUid:c.visitUid,source:{kind:'event'}};rehash(s);
 assert.throws(()=>C.restore(project,s),e=>e.code==='event.deferred');const l=r.exportLog();l.initial=s;assert.throws(()=>C.replay(project,l),e=>e.code==='event.deferred');const lines=[...r.exportLogLines()],h=JSON.parse(lines[0]);h.initial=s;lines[0]=JSON.stringify(h);assert.throws(()=>C.replayLogLines(project,lines),e=>e.code==='event.deferred');
});
for(const scope of ['Session','State','Object','Manual'])for(const after of ['stop','remove'])await test(`history-completion-absent-${scope}-${after}`,'N02/valid-history-origin',()=>{
 const {r,project}=setup(d=>{d.animations=[anim('f',{scope,count:1,fill:'hold',historyTimePolicy:'restart'})];d.states[0].entry=[{op:'start',id:'f'}];d.states[0].transitions.push({id:'done',event:'animation.complete',target:'b'});d.states[0].on=[{event:'go',actions:[after==='stop'?{op:'stop',uid:'a1'}:{op:'remove',id:'obj'}]}]});
 send(r,'hold-progression',0,{held:true});r.advanceTo(100);send(r,'go',101);send(r,'next',102);const s=r.snapshot();assert.ok(s.state.history[0].content.deferred);assert.equal(s.state.history[0].content.animations.a1,undefined);const q=C.restore(project,s),b=C.replay(project,r.exportLog());for(const x of [r,q,b]){send(x,'back',103);send(x,'hold-progression',104,{held:false});checkHash(x);assert.equal(x.evaluate().stateId,'b')}assert.deepEqual(q.snapshot(),r.snapshot());assert.equal(b.stateHash(),r.stateHash())
});
for(const edit of ['source-animation','missing-edge','payload-type','source-array','visit-current'])await test('general-deferred-'+edit,'N02/general',()=>{
 const {r,project}=setup(d=>{d.states[0].entry=[sch('t','hit',1)];d.states[0].transitions.push({id:'hit-edge',event:'hit',target:'b'})});send(r,'hold-progression',0,{held:true});r.advanceTo(1);const s=r.snapshot(),c=s.state.content;
 if(edit==='source-animation')c.deferred.source={kind:'animation',generation:1,targetUid:'o1',owner:{scope:'Session',uid:'session'},startOrdinal:1};
 if(edit==='missing-edge'){c.deferred.type='one';c.deferred.payload={}}if(edit==='payload-type')c.deferred.payload.extra=4;if(edit==='source-array')c.deferred.source=[];if(edit==='visit-current')c.deferred.visitUid='v2';rehash(s);assert.throws(()=>C.restore(project,s));
});
for(const mode of ['empty','flat'])for(const mutate of ['missing-end','tail-missing','count','time','rootSeq','hash'])await test(`Log3-${mode}-${mutate}`,'N03/flat',()=>{
 const {r,project}=setup(d=>d.states[0].on=[{event:'go',actions:[inc()]}]);if(mode==='flat'){send(r,'go');send(r,'go')}
 const log=r.exportLog();assert.ok(log.operations);if(mutate==='missing-end')delete log.end;
 if(mutate==='tail-missing'){if(mode==='empty'){delete log.end}else log.operations.pop()}
 if(mutate==='count')log.end.recordCount++;if(mutate==='time')log.end.timeUs++;if(mutate==='rootSeq')log.end.rootSeq++;if(mutate==='hash')log.end.hash='0'.repeat(64);assert.throws(()=>C.replay(project,log));
});
for(const n of [4096,4097])await test('record-boundary-coalesced-advance-'+n,'N03/count',()=>{
 const {r,project}=setup(d=>d.states[0].on=[{event:'go',actions:[inc()]}]);for(let i=0;i<n;i++)send(r,'go');r.advanceTo(1);const l=r.exportLog(),lines=r.exportLogLines();r.advanceTo(2);r.advanceTo(3);assert.equal(C.replay(project,l).snapshot().state.t,1);assert.equal(C.replayLogLines(project,lines).snapshot().state.t,1);const q=C.replay(project,r.exportLog());assert.equal(q.stateHash(),r.stateHash());assert.equal(r.exportLog().end.recordCount,n+1)
});
finish('docs/validation/phase2-independent/final-boundaries-results.json');
