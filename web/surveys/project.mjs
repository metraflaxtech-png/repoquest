// Offline only. Project static syntax; never evaluate source or package scripts.
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { eligible, lex, literalJS, goSelectors, bindings } from '../scan-facts.mjs';
import { builtinRoot, builtinSyntax } from '../import-roots.mjs';
import { readText } from '../scan.mjs';

function goSyntax(facts) {
  const out=new Set(), refs=new Set();
  if(facts.constrained)out.add('//go:build constrained');
  let block=false,group=false,nesting=0;
  for(let i=0;i<facts.clean.length;i++){
    const code=facts.mask[i],line=facts.clean[i];
    if(/^\s*import\s*\(/.test(code))block=true;
    if(block||/^\s*import(?:\s|$)/.test(code)){
      for(const m of line.matchAll(/["\x60]([^"\x60]+)["\x60]/g)){
        const alias=line.slice(0,m.index).trim().replace(/^import(?:\s*\()?\s*/,'').trim();
        if(!alias||/^(?:[A-Za-z_]\w*|\.)$/.test(alias))out.add('import '+(alias?alias+' ':'')+JSON.stringify(m[1]));
      }
    }
    if(block&&code.includes(')'))block=false;
    let m=/^package\s+(\w+)/.exec(code);
    if(m)out.add('package '+m[1]);
    if(/^func\s+init\s*\(\s*\)/.test(code))out.add('func init()');
    if(/^(?:const|var|type)\s*\(\s*$/.test(code)){group=true;continue}
    if(group&&!nesting&&/^\s*\)/.test(code)){group=false;continue}
    m=group?(nesting?null:/^\s+([A-Z]\w*)\b/.exec(code)):/^(?:type|func|var|const)\s+([A-Z]\w*)\b/.exec(code);
    if(m)out.add('var '+m[1]);
    if(group)nesting+=(code.match(/[({\[]/g)||[]).length-(code.match(/[)}\]]/g)||[]).length;
  }
  const code=facts.mask.join('\n'),names=new Set([...goSelectors(code)].map(m=>m[1]));
  const shadows=bindings(code,names,false);
  for(const m of goSelectors(code))if(!shadows(m[1],m.index))refs.add(m[1]+'.'+m[2]);
  return [...out,...refs].join('\n');
}

function manifest(path,clean){
  if(path.endsWith('.json')){
    try{
      const cfg=JSON.parse(clean.join('\n').replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g,s=>s===','?'':s));
      const entry={};
      for(const key of ['name','exports','main','workspaces','extends'])if(Object.hasOwn(cfg,key))entry[key]=cfg[key];
      if(cfg.compilerOptions)entry.compilerOptions={baseUrl:cfg.compilerOptions.baseUrl,paths:cfg.compilerOptions.paths};
      return JSON.stringify(entry);
    }catch{return ''}
  }
  if(path.endsWith('.yaml')){
    const start=clean.indexOf('packages:');
    if(start<0)return '';
    let end=start+1;
    while(end<clean.length&&/^\s*-/.test(clean[end]))end++;
    return clean.slice(start,end).join('\n');
  }
  return clean.map(s=>s.split('//')[0].trim()).filter(line=>/^(?:module |require |replace |use |\S+\s+v\S+|\)|\.\/)/.test(line)||line.includes(' => ')).join('\n');
}

function projection(path,lang,facts) {
  if(lang==='Go')return goSyntax(facts);
  if(lang==='JavaScript'||lang==='TypeScript'){
    const refs=literalJS(facts).map(([s,kind])=>kind==='require'?'require('+JSON.stringify(s)+');':'import '+JSON.stringify(s)+';');
    if(builtinRoot(path,facts.clean))refs.push(builtinSyntax);
    return [...new Set(refs)].join('\n');
  }
  if(lang==='Python')return facts.clean.filter(line=>/^\s*(?:from\s+[\w.]+\s+import|import\s+)/.test(line))
    .map(s=>s.split(';')[0].trim()).join('\n');
  if(lang==='Rust'){
    const refs=new Set();
    for(const s of facts.mask){
      const m=/\bmod\s+[A-Za-z_]\w*\s*;/.exec(s),u=/\buse\s+(?:crate|self|super)::[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*/.exec(s);
      if(m)refs.add(m[0]);
      if(u)refs.add(u[0]+';');
    }
    return [...refs].join('\n');
  }
  if(lang==='C'||lang==='C++'){
    return facts.clean.flatMap(s=>{
      const m=/^\s*#\s*include\s*("[^"]+"|<[A-Za-z_][\w.-]*(?:\/[\w.-]+)+>)/.exec(s);
      return m?['#include'+m[1]]:[];
    }).join('\n');
  }
  return manifest(path,facts.clean);
}

for await(const line of createInterface({input:process.stdin})){
  const row=JSON.parse(line);
  if(!Array.isArray(row)){process.stdout.write(JSON.stringify(row)+'\n');continue}
  const [path,sha,size,mode,raw]=row, data=Buffer.from(raw,'base64');
  const partial=data.length<size, text=readText(data,partial);
  if(text===null)continue;
  const scanned=partial?1+Math.max(data.lastIndexOf(10),data.lastIndexOf(13)):size;
  const lang=eligible(path), facts=lex(text,lang),source=projection(path,lang,facts);
  const lines=(text.match(/\n/g)||[]).length+Number(!!text&&!text.endsWith('\n'));
  if(Buffer.byteLength(source)>128*1024||source.includes('\0'))continue;
  const result=[path,sha,size,mode,scanned,lines,facts.todos,source];
  if(!process.stdout.write(JSON.stringify(result)+'\n'))await once(process.stdout,'drain');
}
