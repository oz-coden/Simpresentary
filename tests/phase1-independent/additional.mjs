import {assert,C,P,setup,doc,send,ev,inc,sch,anim,independentHash,checkHash,test,finish} from './runners/common.mjs';
import {writeFileSync} from 'node:fs';
const clone=structuredClone;
const reject={op:'not',arg:{op:'true'}};
const rehash=s=>(s.stateHash=independentHash(s.state),s);
const verify=(r,p)=>{checkHash(r);assert.equal(C.restore(p,r.snapshot()).stateHash(),r.stateHash());assert.equal(C.replay(p,r.exportLog()).stateHash(),r.stateHash());assert.equal(C.replayLogLines(p,r.exportLogLines()).stateHash(),r.stateHash())};
// New lifecycle combinations, not copies of product regression tests.
for(const owner of ['State','Object'])for(const oldDelay of [0,3])for(const newDelay of [0,7])await test(`N01-${owner}-${oldDelay}-${newDelay}`,'N01',()=>{
 const {r,project}=setup(d=>{
  if(owner==='State'){
   d.states[0].on=[{event:'next',actions:[sch('same','one',oldDelay,'State'),{op:'raise',event:ev('two')}]}];
   d.states[1].entry=[sch('same','three',newDelay,'State')];
  }else{
   d.objects.push({id:'other',kind:'shape',initial:false});
   d.states[0].on=[{event:'go',actions:[sch('same','one',oldDelay,'Object','content',{objectId:'obj'}),{op:'remove',id:'obj'},{op:'create',id:'other',templateId:'obj'},{op:'raise',event:ev('two')},sch('same','three',newDelay,'Object','content',{objectId:'other'})]}];
  }
 });
 assert.deepEqual(send(r,owner==='State'?'next':'go').trace,[owner==='State'?'next':'go','two',...(newDelay?[]:['three'])]);
 const s=r.snapshot().state;assert.equal(s.allocator.reservation,2);assert.equal(s.content.timers.length,newDelay?1:0);
 if(newDelay){assert.equal(s.content.timers[0].uid,2);assert.deepEqual(r.advanceTo(7).trace,['three'])}
 verify(r,project);
});
await test('N01-three-owners-one-FIFO','N01/FIFO',()=>{
 const {r,project}=setup(d=>{d.objects.push({id:'other',kind:'shape',initial:false},{id:'last',kind:'shape',initial:false});
 d.states[0].on=[{event:'go',actions:[sch('x','one',0,'Object','content',{objectId:'obj'}),{op:'remove',id:'obj'},{op:'create',id:'other',templateId:'obj'},sch('x','one',0,'Object','content',{objectId:'other'}),{op:'raise',event:ev('two')},{op:'remove',id:'other'},{op:'create',id:'last',templateId:'obj'},sch('x','three',0,'Object','content',{objectId:'last'})]}]});
 assert.deepEqual(send(r,'go').trace,['go','two','three']);assert.equal(r.snapshot().state.allocator.reservation,3);verify(r,project)
});
await test('N01-valid-name-after-tombstone-rejects','N01/rollback',()=>{
 const {r,project}=setup(d=>{d.states[0].on=[{event:'next',actions:[sch('x','one',0,'State')]}];d.states[1].entry=[sch('x','two',7,'State'),sch('x','three',0,'State')]});
 const s=r.snapshot(),l=r.exportLog();assert.throws(()=>send(r,'next'),e=>e.code==='timer.duplicate');assert.deepEqual(r.snapshot(),s);assert.deepEqual(r.exportLog(),l);verify(r,project)
});
await test('N01-failure-after-reused-zero-delivery','N01/rollback',()=>{
 const {r,project}=setup(d=>{d.states[0].on=[{event:'next',actions:[sch('x','one',0,'State')]}];d.states[1].entry=[sch('x','two',0,'State')];d.states[1].on=[{event:'two',actions:[inc(),{op:'random',variable:'r',stream:'x'},{op:'remove',id:'obj'},{op:'assert',guard:reject}]}]});
 const s=r.snapshot(),l=r.exportLog();for(let i=0;i<4;i++){assert.throws(()=>send(r,'next'),e=>e.code==='action.assert');assert.deepEqual(r.snapshot(),s);assert.deepEqual(r.exportLog(),l)}verify(r,project)
});
await test('N01-reenter-revisit-cancel-iterations','N01/visit',()=>{
 const {r,project}=setup(d=>{d.states[0].entry=[sch('x','hit',9,'State')];d.states[0].on=[{event:'go',actions:[{op:'cancel',id:'x'},sch('x','one',0,'State'),{op:'cancel',id:'x'},sch('x','two',0,'State')]}];d.states[0].transitions.push({id:'self',event:'go',target:'a',reenter:true})});
 for(let i=0;i<8;i++){assert.deepEqual(send(r,'go').trace,['go']);const s=r.snapshot().state;assert.equal(s.content.timers.length,1);assert.equal(s.content.timers[0].owner.uid,s.content.visitUid);verify(r,project)}
 assert.deepEqual(r.advanceTo(9).trace,['hit']);verify(r,project)
});
// Held completion origins outlive records and generations. Same definition != same UID.
function held({scope='Session',fill='restore',after='none',policy='restore',multiple=false}={}){
 const x=setup(d=>{d.animations=[anim('f',{count:1,scope,fill,historyTimePolicy:policy})];d.states[0].entry=[{op:'start',id:'f'},...(multiple?[{op:'start',id:'f'}]:[])];d.states[0].transitions.push({id:'done',event:'animation.complete',target:'b'});
 for(const s of d.states)s.on=[{event:'stop',actions:[{op:'stop',uid:'a1'}]},{event:'bad',actions:[{op:'remove',id:'obj'}]},{event:'start',actions:[{op:'start',id:'f'}]}]});
 send(x.r,'hold-progression',0,{held:true});x.r.advanceTo(100);
 if(after==='stop')send(x.r,'stop');if(after==='remove')send(x.r,'bad');
 return x;
}
for(const scope of ['Session','State','Object','Manual'])for(const after of ['none','stop','remove'])await test(`N02-origin-${scope}-${after}`,'N02/normal-origin',()=>{
 // fill=hold keeps a completed record for explicit stop after delivery.
 const {r,project}=held({scope,after,fill:'hold'});const origin=clone(r.snapshot().state.content.deferred);assert.equal(origin.source.kind,'animation');verify(r,project);
 const q=C.restore(project,r.snapshot()),b=C.replayLogLines(project,r.exportLogLines());
 for(const x of [r,q,b])send(x,'hold-progression',101,{held:false});assert.equal(r.evaluate().stateId,'b');assert.deepEqual(q.snapshot(),r.snapshot());assert.equal(b.stateHash(),r.stateHash());verify(r,project)
});
for(const policy of ['continue','restore','restart'])await test('N02-history-origin-'+policy,'N02/history',()=>{
 const {r,project}=held({fill:'hold',policy,multiple:true});send(r,'next',110);verify(r,project);const q=C.restore(project,r.snapshot());
 send(r,'back',120);send(q,'back',120);assert.deepEqual(q.snapshot(),r.snapshot());const c=r.snapshot().state.content;assert.equal(c.deferred.payload.uid,'a1');assert.equal(c.deferred.source.startOrdinal,1);assert.ok(c.animations.a2);assert.equal(c.animations.a2.definitionId,'f');
 if(policy==='restart')assert.ok(c.animations.a1.generation>c.deferred.source.generation);
 verify(r,project);send(r,'hold-progression',120,{held:false});assert.equal(r.evaluate().stateId,'b');verify(r,project)
});
const originMutations=[
 ['root-back',c=>{c.deferred.type='back';c.deferred.payload={};c.deferred.source={kind:'event'}}],
 ['root-pause',c=>{c.deferred.type='pause-content';c.deferred.payload={};c.deferred.source={kind:'event'}}],
 ['source-general',c=>c.deferred.source={kind:'event'}],['visit',c=>c.deferred.visitUid='v999'],
 ['UID-same-definition',c=>c.deferred.payload.uid='a2'],['owner',c=>c.deferred.source.owner.uid='o1'],
 ['target',c=>c.deferred.source.targetUid='o99'],['ordinal',c=>c.deferred.source.startOrdinal=2],
 ['generation-high', (c,s)=>c.deferred.source.generation=s.allocator.generation+1],
 ['generation-zero',c=>c.deferred.source.generation=0],['extra-payload',c=>c.deferred.payload.extra=1],
 ['extra-source',c=>c.deferred.source.extra=1],['held-false',c=>c.progressionHeld=false],
 ['active-current-origin',(c,s)=>{s.allocator.reservation=3;const a=c.animations.a1;a.temporal.completed=false;a.temporal.status='active';a.temporal.life=[0,1];c.timers.push({id:'animation-a1',uid:3,ordinal:3,epoch:0,domain:'content',dueUs:200,owner:clone(a.owner),kind:'animation',event:null,animationUid:'a1',generation:a.generation})}]
];
for(const [name,mutate]of originMutations)for(const history of [false,true])await test(`N02-forge-${name}-${history}`,'N02/forged-origin',()=>{
 const {r,project}=held({fill:'hold',multiple:true});if(history)send(r,'next',110);
 const s=r.snapshot(),c=history?s.state.history.at(-1).content:s.state.content;mutate(c,s.state);rehash(s);
 assert.throws(()=>C.restore(project,s));const l=r.exportLog();l.initial=s;assert.throws(()=>C.replay(project,l));const lines=[...r.exportLogLines()],h=JSON.parse(lines[0]);h.initial=s;lines[0]=JSON.stringify(h);assert.throws(()=>C.replayLogLines(project,lines));
});
for(const id of ['bad id','constructor','__proto__','x.y','',42,'x'.repeat(81)])for(const history of [false,true])await test(`N02-reservation-ID-${String(id).slice(0,12)}-${history}`,'N02/ID',()=>{
 const {r,project}=setup(d=>d.states[0].entry=[sch('valid','hit',100)]);if(history)send(r,'next',1);const s=r.snapshot(),c=history?s.state.history[0].content:s.state.content;c.timers[0].id=id;rehash(s);assert.throws(()=>C.restore(project,s));const l=r.exportLog();l.initial=s;assert.throws(()=>C.replay(project,l));
});
await test('N02-generated-reservation-ID-namespace','N02/ID',()=>{
 const {r,project}=setup(d=>{d.animations=[anim('f',{count:1})];d.states[0].entry=[{op:'start',id:'f'},sch('animation-a99','hit',50)]});
 assert.deepEqual(r.snapshot().state.content.timers.map(t=>[t.id,t.kind]),[['animation-a1','animation'],['animation-a99','event']]);verify(r,project);assert.deepEqual(r.advanceTo(100).trace,['hit','animation.complete']);verify(r,project)
});
await test('N02-active-run-origin-isolated','N02/forged-origin',()=>{
 const {r,project}=setup(d=>{d.animations=[anim('f',{count:1,fill:'hold'})];d.states[0].entry=[{op:'start',id:'f'}];d.states[0].transitions.push({id:'done',event:'animation.complete',target:'b'})});send(r,'hold-progression',0,{held:true});r.advanceTo(40);const s=r.snapshot(),c=s.state.content,a=c.animations.a1;c.deferred={type:'animation.complete',payload:{uid:a.uid,definitionId:a.definitionId},visitUid:c.visitUid,source:{kind:'animation',generation:a.generation,targetUid:a.targetUid,owner:clone(a.owner),startOrdinal:a.startOrdinal}};rehash(s);
 assert.throws(()=>C.restore(project,s),e=>e.code==='snapshot.event');const l=r.exportLog();l.initial=s;assert.throws(()=>C.replay(project,l),e=>e.code==='snapshot.event')
});
for(const change of ['duplicate-frame','current-visit','highwater','zero-visit'])await test('N02-visit-'+change,'N02/visit',()=>{
 const {r,project}=setup();send(r,'next',1);send(r,'next',2);const s=r.snapshot();
 if(change==='duplicate-frame')s.state.history.push(clone(s.state.history[0]));if(change==='current-visit')s.state.history[0].content.visitUid=s.state.content.visitUid;if(change==='highwater')s.state.allocator.visit=1;if(change==='zero-visit')s.state.content.visitUid='v0';rehash(s);assert.throws(()=>C.restore(project,s))
});
await test('N02-valid-visits-eviction-and-branch','N02/visit-normal',()=>{
 const {r,project}=setup(d=>d.budget={history:3});for(let i=1;i<=17;i++){send(r,'next',i);const s=r.snapshot().state;assert.equal(new Set([s.content.visitUid,...s.history.map(f=>f.content.visitUid)]).size,s.history.length+1);verify(r,project)}
 send(r,'back',18);send(r,'back',19);send(r,'next',20);verify(r,project);assert.equal(r.snapshot().state.history.length,2)
});
// Complete Log3 end independently reconciled with encoded records and public state.
function chunks(l){return l.operations?(l.operations.length?[JSON.stringify(l.operations)]:[]):l.chunks}
function endCheck(r,l){const c=chunks(l),s=r.snapshot().state;assert.equal(l.formatVersion,3);assert.deepEqual(l.end,{kind:'end',chunkCount:c.length,recordCount:c.reduce((n,x)=>n+JSON.parse(x).length,0),timeUs:s.t,rootSeq:s.rootSeq,hash:independentHash(s)});for(const x of c){assert.ok(Buffer.byteLength(x)<=1048576);assert.ok(JSON.parse(x).length<=4096)}}
const chunked=(l)=>{const x=clone(l);x.chunks=chunks(x);delete x.operations;return x};
for(const count of [0,1,4095,4096,4097,8200])await test('N03-count-'+count,'N03/normal',()=>{
 const {r,project}=setup(d=>d.states[0].on=[{event:'go',actions:[inc()]}]);for(let i=0;i<count;i++)send(r,'go');const l=r.exportLog();endCheck(r,l);verify(r,project);assert.equal(C.replay(project,chunked(l)).stateHash(),r.stateHash());
 const lazy=r.exportLogLines(),saved=clone(l);send(r,'go');r.advanceTo(1);assert.deepEqual(l,saved);assert.equal(C.replay(project,l).snapshot().state.content.variables.n,count);assert.equal(C.replayLogLines(project,lazy).snapshot().state.content.variables.n,count);endCheck(r,r.exportLog());
 return{count,chunks:chunks(l).map(x=>({bytes:Buffer.byteLength(x),records:JSON.parse(x).length}))}
});
let base,baseLines,bp;
await test('N03-1MiB-multiple-chunks','N03/normal',()=>{
 const {r,project}=setup(d=>{d.events.push({id:'large',fields:{text:'string'}});d.states[0].on=[{event:'large',actions:[inc()]}]});for(let i=0;i<40;i++)send(r,'large',0,{text:String(i)+':'+('a'.repeat(60000))});
 const l=r.exportLog();assert.ok(l.chunks.length>=3);endCheck(r,l);verify(r,project);base=l;baseLines=[...r.exportLogLines()];bp=project;return{bytes:l.chunks.map(Buffer.byteLength),records:l.chunks.map(x=>JSON.parse(x).length)}
});
const corruptions=[
 ['tail-one',x=>x.chunks.pop()],['tail-two',x=>x.chunks.splice(-2)],['end-missing',x=>delete x.end],['end-and-tail',x=>{delete x.end;x.chunks.pop()}],
 ['middle-missing',x=>x.chunks.splice(1,1)],['duplicate',x=>x.chunks.push(x.chunks.at(-1))],['reorder',x=>x.chunks.reverse()],
 ['chunk-count',x=>x.end.chunkCount++],['record-count',x=>x.end.recordCount--],['time',x=>x.end.timeUs++],['rootSeq',x=>x.end.rootSeq--],['hash',x=>x.end.hash='f'.repeat(64)],
 ['end-unknown',x=>x.end.unknown=1],['end-kind',x=>x.end.kind='finish'],['end-negative',x=>x.end.recordCount=-1],['end-fraction',x=>x.end.timeUs=0.5],
 ['initial-invalid',x=>{x.initial.state.content.random=[];rehash(x.initial)}],['old-log-1',x=>x.formatVersion=1],['old-log-2',x=>x.formatVersion=2],['future-log',x=>x.formatVersion=4],['old-snapshot',x=>x.initial.formatVersion=1],
 ['truncated-record',x=>x.chunks[x.chunks.length-1]=x.chunks.at(-1).slice(0,-1)],['extra-data',x=>x.extra=[]],
];
for(const [id,mutate]of corruptions)for(const mode of ['object','JSONL'])await test(`N03-corrupt-${mode}-${id}`,'N03/integrity',()=>{
 const l=clone(base);mutate(l);
 if(mode==='object')assert.throws(()=>C.replay(bp,l));
 else{const {end,chunks,...header}=l;const lines=[JSON.stringify(header),...chunks,...(end?[JSON.stringify(end)]:[])];assert.throws(()=>C.replayLogLines(bp,lines))}
});
for(const tail of ['array','end','garbage','partial-end','partial-chunk'])await test('N03-after-end-'+tail,'N03/JSONL',()=>{
 const lines=baseLines.slice();if(tail==='array')lines.push('[]');if(tail==='end')lines.push(lines.at(-1));if(tail==='garbage')lines.push('garbage');if(tail==='partial-end')lines[lines.length-1]=lines.at(-1).slice(0,-3);if(tail==='partial-chunk')lines[lines.length-2]=lines.at(-2).slice(0,-3);assert.throws(()=>C.replayLogLines(bp,lines))
});
await test('N03-full-prefix-and-replay-continue','N03/prefix',()=>{
 const {r,project}=setup(d=>{d.budget={boundaries:1};d.states[0].entry=[sch('a','one',10),sch('b','two',10),sch('c','three',10)];d.states[0].on=[{event:'one',actions:[inc()]},{event:'two',actions:[inc('n',2)]},{event:'three',actions:[inc('n',4)]}]});
 assert.throws(()=>r.advanceTo(30),e=>e.code==='runtime.budget');const l=r.exportLog();endCheck(r,l);const q=C.replay(project,l),b=C.restore(project,r.snapshot());assert.equal(q.snapshot().state.content.variables.n,1);assert.throws(()=>q.advanceTo(30));assert.throws(()=>r.advanceTo(30));assert.throws(()=>b.advanceTo(30));r.advanceTo(30);q.advanceTo(30);b.advanceTo(30);assert.deepEqual(q.snapshot(),r.snapshot());assert.deepEqual(b.snapshot(),r.snapshot());verify(r,project)
});
await test('N03-Snapshot3-new-Log3','N03/restore',()=>{
 const {r,project}=held({fill:'hold'});send(r,'next',110);const s=r.snapshot();assert.equal(s.formatVersion,3);const q=C.restore(project,s),l=q.exportLog();assert.equal(l.end.recordCount,0);assert.equal(l.end.chunkCount,0);assert.equal(l.end.timeUs,110);assert.equal(l.end.rootSeq,s.state.rootSeq);endCheck(q,l);verify(q,project);send(q,'back',120);send(q,'hold-progression',120,{held:false});verify(q,project)
});
await test('N03-export-view-coalesced-advance','N03/immutability',()=>{
 const {r,project}=setup();r.advanceTo(1);const log=r.exportLog(),lines=r.exportLogLines(),saved=clone(log);for(let i=2;i<300;i++)r.advanceTo(i);assert.deepEqual(log,saved);assert.equal(C.replay(project,log).snapshot().state.t,1);assert.equal(C.replayLogLines(project,lines).snapshot().state.t,1);endCheck(r,r.exportLog());verify(r,project)
});
finish('docs/validation/phase2-independent/additional-results.json');
