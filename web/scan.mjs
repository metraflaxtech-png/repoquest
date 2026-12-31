// Produce the same version 1 world in the browser and in the offline fixture runner.
import { strip, compare, eligible, generatedOutput, repoquestLayout, lex, edges, symbols, headerSummary, explicitExports } from './scan-facts.mjs';
import { canSamplePrefix, readPlan } from './rank.mjs';

export { compare, eligible, generatedOutput, repoquestLayout, canSamplePrefix, readPlan };
import {LIMIT_WARNING} from './repository.mjs';
export {LIMIT_WARNING};

function cycles(rows) {
  const graph=new Map(rows.map(r=>[r.path,r])),order=[],seen=new Set(),result=[];
  for(const row of rows){if(seen.has(row.path))continue;seen.add(row.path);const stack=[[row.path,0]];
    while(stack.length){const top=stack[stack.length-1],neighbors=graph.get(top[0]).imports;
      if(top[1]>=neighbors.length){order.push(top[0]);stack.pop();continue}
      const v=neighbors[top[1]++];if(!seen.has(v)){seen.add(v);stack.push([v,0])}}
  }
  seen.clear();for(const p of order.reverse()){
    if(seen.has(p))continue;const members=[],todo=[p];seen.add(p);
    while(todo.length){const v=todo.pop();members.push(v);for(const other of graph.get(v).imported_by)if(!seen.has(other)){seen.add(other);todo.push(other)}}
    if(members.length>1||graph.get(p).imports.includes(p))result.push(members.sort(compare));
  }return result.sort((a,b)=>compare(a[0],b[0]));
}
const decoder=new TextDecoder('utf-8',{fatal:true});
function completeBytes(bytes){return 1+Math.max(bytes.lastIndexOf(10),bytes.lastIndexOf(13))}
// Never treat a symbol or path cut off mid-line as an observed fact.
export function readText(bytes,partial=false) {
  if(bytes.includes(0))return null;
  try{if(partial){
    new TextDecoder('utf-8',{fatal:true}).decode(bytes,{stream:true});
    bytes=bytes.subarray(0,completeBytes(bytes));
  }return decoder.decode(bytes).replace(/\r\n?/g,'\n')}catch{return null}
}
export function scan(records,{name='repository',commit=null,maxFiles=1000,maxBytes=12*1024*1024,perFile=128*1024,fileSizes=new Map(),partialFiles=new Set(),preparedFacts=new Map(),knownPaths=null,indexedFacts=new Map()}={}) {
  for(const [n,hard] of [[maxFiles,1000],[maxBytes,12*1024*1024],[perFile,128*1024]])
    if(!Number.isSafeInteger(n)||n<0||n>hard)throw Error('scan limit exceeds supported bounds');
  if(commit!==null && !/^[a-fA-F0-9]{7,64}$/.test(commit))throw Error('invalid commit ID');
  const raw=[...(records instanceof Map?records:Object.entries(records))];
  const ownLayout=repoquestLayout(raw.map(([p])=>p));
  const entries=raw.filter(([p])=>eligible(p)&&!(ownLayout&&generatedOutput(p)));
  const data=new Map(entries),sampling=entries.length>maxFiles||entries.reduce((n,[p,b])=>n+(canSamplePrefix(p)?Math.min(perFile,b?.length??0):b?.length<=perFile?b.length:0),0)>maxBytes;
  const plan=readPlan(data.keys(),name,sampling);
  const files=[],source=new Map(),regions=new Map(),byPath=new Map();
  let used=0,truncated=false;
  for(const p of plan){
    const body=data.get(p),size=fileSizes.get(p)??body?.length;
    // A pinned index may contain compact import observations, never a saved
    // map. Re-resolve its syntax against this sample. Descriptions, symbols
    // and exports must come from real source text, not the projection.
    const index=indexedFacts.get(p),read=body?.length??0;
    if(!Number.isSafeInteger(size)||size<read||(!body&&!index)||
       (body&&((size>read)!==partialFiles.has(p))))throw Error('invalid source length');
    const partial=read>perFile||size>read,bytes=body?.subarray(0,perFile);
    if(files.length>=maxFiles||(body&&partial&&(!canSamplePrefix(p)||!bytes.length))||Math.min(read,perFile)>maxBytes-used){truncated=true;continue}
    used+=Math.min(read,perFile);
    const txt=body?readText(bytes,partial):null;if(body&&txt===null)continue;
    const lang=eligible(p),facts=body?preparedFacts.get(p)??lex(txt,lang):null;
    const observed=body?(partial?completeBytes(bytes):size):0;
    const indexed=index&&(!body||index.scannedBytes>observed);
    const graph=indexed?lex(index.source,lang):facts;
    source.set(p,graph);plan.observe(p,lang,graph);
    const lines=indexed?index.lines:(txt.match(/\n/g)||[]).length+Number(Boolean(txt)&&!txt.endsWith('\n'));
    const row={path:p,language:lang,bytes:size,lines,imports:[],imported_by:[],
      todos:indexed?index.todos:facts.todos,symbols:facts?symbols(facts.mask,lang):[]};
    const count=indexed?index.scannedBytes:observed;
    if(count<size)row.scanned_bytes=count;
    if(facts){
      const summary=headerSummary(txt,lang),names=explicitExports(facts.clean,facts.mask,lang);
      if(summary)row.summary=summary;
      if(names.length)row.exports=names;
    }
    files.push(row);byPath.set(p,row);
  }
  files.sort((a,b)=>compare(a.path,b.path));
  for(const {path:p} of files){const reg=p.includes('/')?p.split('/')[0]:'.';
    if(!regions.has(reg))regions.set(reg,[]);regions.get(reg).push(p);
  }
  // An unread tree path can rule out an ambiguous import, but cannot
  // supply an edge in either direction without observed source evidence.
  // A partial read can also end before its first complete line. Distinguish
  // it from a verified empty file, which is a valid import target.
  const observedFiles=files.filter(row=>row.scanned_bytes!==0);
  const limited=edges(observedFiles,source,new Set(knownPaths??data.keys()));
  for(const row of files)for(const other of row.imports)byPath.get(other).imported_by.push(row.path);
  name=strip(String(name));if(!name||[...name].length>200||/[\x00-\x1f\x7f/@\\:\uD800-\uDFFF]/u.test(name))name='repository';
  return {schema_version:1,repo:{name,commit,total_files:entries.length,scanned_files:files.length,truncated},files,
    regions:[...regions.keys()].sort(compare).map(n=>({name:n,paths:regions.get(n)})),cycles:cycles(files),history:null,warnings:[...(truncated?[LIMIT_WARNING]:[]),...(files.some(r=>r.scanned_bytes!==undefined)?['Large source files show facts from a bounded prefix.']:[]),...(limited?['Dependency link limits omitted edges; cycles may be incomplete.']:[])]};
}
