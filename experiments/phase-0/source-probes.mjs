// Fixed-source research probes. No Simpresentary product runtime is implemented here.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const source = resolve(process.argv[2] ?? '../research-source');
const manifest = JSON.parse(await readFile(new URL('../../docs/research/source-manifest.json', import.meta.url), 'utf8'));
const checks = [];
let assertions = 0;
const eq = (a,b) => { assert.deepEqual(a,b); assertions++; };
const ok = a => { assert.ok(a); assertions++; };
const throws = (f,re) => { assert.throws(f,re); assertions++; };
const work = await mkdtemp(join(tmpdir(),'simpresentary-phase0-'));
try {
  for (const n of ['Simpludify','Scenistry']) {
    const m = manifest.repositories.find(r => r.repository === `oz-coden/${n}`);
    for (const f of m.downloaded) {
      const bytes = await readFile(join(source,n,f.path));
      const digest = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
      assert.equal(digest,f.blobSha,`${n}/${f.path}`);
    }
    checks.push({name:`source integrity ${n}`,files:m.downloaded.length,result:'pass'});
  }
  // Import resolution adaptation only, in a disposable copy; original files stay untouched.
  await cp(join(source,'Simpludify','packages/core/src'),join(work,'core'),{recursive:true});
  async function imports(dir) {
    for (const entry of await readdir(dir,{withFileTypes:true})) {
      const p=join(dir,entry.name);
      if(entry.isDirectory()) await imports(p);
      else if(p.endsWith('.ts')) {
        const text=await readFile(p,'utf8');
        await writeFile(p,text.replace(/((?:from\s*|import\s*)["'])(\.[^"']+)(["'])/g,
          (all,left,path,right)=> /\.[a-z]+$/i.test(path) ? all : `${left}${path}.ts${right}`));
      }
    }
  }
  await imports(join(work,'core'));
  const core=await import(pathToFileURL(join(work,'core/index.ts')));
  const {Engine,Actor,Motion,Transform,FixedStepRunner,RandomManager,ReplayRecorder,Scene,EventBus,defineEvent}=core;
  const results=[];
  for(const hz of [30,60,144]) {
    const e=new Engine({seed:42});const a=e.scene.add(new Actor());const t=a.add(new Transform());
    a.add(new Motion({speed:60,x:1}));const r=new FixedStepRunner(e,{maxSteps:16});
    for(let i=0;i<hz*10;i++)r.advance(1/hz);
    results.push({x:t.x,steps:e.stepCount});e.dispose();
  }
  eq(results,[{x:600,steps:600},{x:600,steps:600},{x:600,steps:600}]);
  checks.push({name:'fixed step across host frame rates',result:'pass',results});
  const e=new Engine({seed:42});const r=new FixedStepRunner(e,{step:.1,maxSteps:2,maxFrameDelta:.5});
  const drop=r.advance(1.05);eq(drop.steps,2);ok(Math.abs(drop.droppedSeconds-.85)<1e-10);
  checks.push({name:'fixed step drops excess time',result:'pass',droppedSeconds:drop.droppedSeconds});e.dispose();
  const a=new RandomManager(123),b=new RandomManager(123);
  a.stream('unrelated').next();
  eq(Array.from({length:20},()=>a.stream('packets').next()),Array.from({length:20},()=>b.stream('packets').next()));
  eq(a.snapshot().algorithm,'lcg32-fnv1a-utf16le-v1');
  checks.push({name:'named random stream independence',result:'pass'});a.dispose();b.dispose();
  const re=new Engine({seed:1});const recorder=new ReplayRecorder(re,{controllers:{}});re.step(.1);
  throws(()=>re.activate(new Scene('replacement')),/one Scene/);
  ok(!Object.hasOwn(re.snapshot(),'timers'));eq(typeof re.restore,'undefined');
  checks.push({name:'replay scene restriction and snapshot boundary',result:'pass'});recorder.dispose();re.dispose();
  const bus=new EventBus(),event=defineEvent('probe'),order=[];
  bus.on(event,()=>order.push('a'));bus.on(event,()=>order.push('b'));bus.emit(event,{});eq(order,['a','b']);bus.dispose();
  checks.push({name:'event registration order',result:'pass'});
  const timeline=await import(pathToFileURL(join(source,'Scenistry/src/model/timeline.ts')));
  const tree=await import(pathToFileURL(join(source,'Scenistry/src/model/layer-tree.ts')));
  const keys=[{frame:3,value:0,easing:'linear'},{frame:5,value:20,easing:'linear'}];
  const run=loop=>Array.from({length:12},(_,frame)=>timeline.evaluateAnimation(7,{keys,loop},frame,11));
  eq(run({count:2,gapFrames:1}),[7,7,7,0,10,20,20,0,10,20,20,20]);
  eq(run({count:2,gapFrames:1,direction:'reverse'}),[7,7,7,20,10,0,0,20,10,0,0,0]);
  eq(run({direction:'alternate',untilFrame:9,phaseFrames:1,finish:'base'}),[7,7,7,10,20,20,10,0,0,7,7,7]);
  const expected=run({gapFrames:2,direction:'alternate'});
  for(const frame of [8,1,10,3,0,6,5]) eq(timeline.evaluateAnimation(7,{keys,loop:{gapFrames:2,direction:'alternate'}},frame,11),expected[frame]);
  eq(timeline.ease([.42,0,.58,1],0),0);eq(timeline.ease([.42,0,.58,1],1),1);
  ok(Math.abs(timeline.ease([.42,0,.58,1],.5)-.5)<1e-6);
  checks.push({name:'loop boundaries phase reverse alternate direct sampling Bezier',result:'pass'});
  const base={x:10,y:20,width:10,height:10,rotation:0,opacity:1};
  const layer={id:'world',name:'world',kind:'shape',shape:'rectangle',fill:'#ffffff',inFrame:0,tracks:[],transform:base};
  const scene={id:'s',durationFrames:60,background:'#000000',camera:{x:100,y:50,zoom:2},layers:[layer,{...layer,id:'hud',screenSpace:true}]};
  const [world,hud]=tree.evaluateLayerTree(scene,0,undefined,undefined,{width:320,height:200});
  eq(tree.matrixPoint(world.matrix,{x:0,y:0}),{x:-20,y:40});
  eq(tree.matrixPoint(hud.matrix,{x:0,y:0}),{x:10,y:20});
  const p={x:12,y:34},mat=[2,0,0,3,7,9];eq(tree.matrixPoint(tree.inverseMatrix(mat),tree.matrixPoint(mat,p)),p);
  checks.push({name:'camera world screen and matrix inverse',result:'pass'});
  const report={kind:'research-probes-not-product-tests',node:process.version,assertions,checks,limitations:['Not upstream full test suites','No dependency installation','No browser renderer, font or LAN hardware checks','Simpludify imports adapted in a temporary copy; Node experimental TS transform used']};
  console.log(JSON.stringify(report,null,2));
} finally { await rm(work,{recursive:true,force:true}); }
