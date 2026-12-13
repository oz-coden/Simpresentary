import assert from 'node:assert/strict';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import{writeFileSync}from'node:fs';import{createHash}from'node:crypto';
export {assert};
const root=resolve(process.env.TARGET_ROOT||'audit2-repo');
export const C=await import(pathToFileURL(root+'/packages/core/dist/index.js'));
export const P=await import(pathToFileURL(root+'/packages/project/dist/index.js'));
export const ev=(type,payload={})=>({type,payload});
export const inc=(variable='n',by=1)=>({op:'increment',variable,by});
export const sch=(id,type='hit',delayUs=1,scope='Session',domain='content',extra={})=>({op:'schedule',id,event:ev(type),delayUs,scope,domain,...extra});
export const anim=(id='f',extra={})=>({id,targetId:'obj',scope:'Session',durationUs:100,tracks:[{property:'x',keys:[{offsetUs:0,value:0},{offsetUs:100,value:10}]}],...extra});
export function doc(){return{schemaVersion:1,projectId:'audit2',entryStateId:'a',variables:[{id:'n',type:'number',initial:0},{id:'r',type:'number',initial:0}],events:['go','hit','one','two','three','start','stop','speed','bad','blocked'].map(id=>({id,fields:{}})),objects:[{id:'obj',kind:'shape',base:{x:0}}],notes:[{id:'na',script:'alpha'},{id:'nb',script:'beta'}],states:[{id:'a',notesRef:'na',transitions:[{id:'ab',event:'next',target:'b'}]},{id:'b',notesRef:'nb',transitions:[{id:'bc',event:'next',target:'c'}]},{id:'c',transitions:[{id:'ca',event:'next',target:'a'}]}]}}
export function setup(edit=()=>{},seed=73){const d=doc();edit(d);const project=P.compileProject(d);return{d,project,r:C.createRuntime(project,{seed})}}
export const send=(r,type,t=r.snapshot().state.t,payload={})=>r.dispatch({type,payload,timeUs:t,rootSeq:r.snapshot().state.rootSeq+1});
export const rehash=s=>{s.stateHash=independentHash(s.state);return s};
// Independent canonical serializer + Node standard SHA-256. No product canonical/cache is used.
function jcs(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return'['+v.map(jcs).join(',')+']';return'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+jcs(v[k])).join(',')+'}'}
export const independentHash=s=>createHash('sha256').update(jcs({...s,commitSeq:0})).digest('hex');
export const checkHash=r=>assert.equal(r.stateHash(),independentHash(r.snapshot().state));
export const results=[];
export async function test(id,category,fn){const started=Date.now();try{const detail=await fn();results.push({id,category,pass:true,detail,ms:Date.now()-started});console.log('PASS',id)}catch(e){results.push({id,category,pass:false,error:e.message,code:e.code,ms:Date.now()-started});console.log('FAIL',id,e.code,e.message)}}
export function finish(path='docs/validation/phase2-independent/new-results.json'){const out={baselineAuditHead:'f998cc54f898b4e39644ecf9a1cce5a19f8a2c07',target:'Phase 2 workspace',node:process.version,total:results.length,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,results};writeFileSync(path,JSON.stringify(out,null,2));console.log(JSON.stringify({total:out.total,passed:out.passed,failed:out.failed}));return out}
