// Choose a guardian and build challenges solely from mapped repository facts.
import { hash, list, noise } from './shared.mjs';

// A guardian's palette, shape and gait are seeded by its file path.
const GUARDIANS=[
  {name:'Cinderwing',ink:'#3e263d',shadow:'#843956',body:'#df6857',light:'#ffc66f',spark:'#fff1b1',sky:'#412b43',rows:[
    '...h.....h....','...hh...hh....','...bbi.ibbb...','..ibbbbbbbbi..','.ibhebbbhebi.','ibbbbbbbbbbi..','ibbbllbbbbbi..','..iillllbi....','...ibllllbi...','..ibbbllbbbi..','.ibbbbllbbbi..','.ibbbbiibbbi..','..ibbi..ibbi..','..hhi...ihhi..']},
  {name:'Prism moth',ink:'#302948',shadow:'#675398',body:'#a57bd6',light:'#f5a9c8',spark:'#fff3a9',sky:'#332c52',rows:[
    '.h........h.','..hh....hh..','...hi..ih...','....ibbi....','...ibbbbi...','..ieebbeei..','...ibllbi...','....ihhi....','...ibllbi...','...ibhhbi...','....ibbi....','....ihhi....','.....ii.....']},
  {name:'Tide basilisk',ink:'#193847',shadow:'#287070',body:'#4bbbaa',light:'#a1e3aa',spark:'#ffdc84',sky:'#1c424e',rows:[
    '..h...h......','..hh..hh.....','..ibbbibi....','.ibbbbbbbbi..','ibbebbbbebi..','ibbbbllllbbi.','.iiilllllbbi.','....illlbbbi.','...ibllbbbi..','..ibbllbbi...','.ibbllbbbi...','.ibbbllbbbi..','..ibbbllbbbi.','...iiibbbbbi.','......iiiiii.']}
];
const guardian=o=>GUARDIANS[o.s%GUARDIANS.length];
function bossQuestions(a,o,latest){
  const files=a.objects.map(h=>h.f),f=o.f,paths=files.map(r=>r.path),other=paths.filter(p=>p!==f.path);
  const names=x=>list(x.symbols).map(v=>v&&v.name),exportsOf=x=>list(x.exports);
  const valid=x=>typeof x==='string'&&x.trim().length>0;
  const ordered=(seq,salt)=>[...new Set(seq)].map(v=>[noise(hash(v),salt,o.s),v])
    .sort(([a,x],[b,y])=>a-b||(x<y?-1:x>y?1:0)).map(pair=>pair[1]);
  const pool=[];
  function fact(type,prompt,answers,universe,backups=[]){
    const good=new Set(answers.filter(valid));if(!good.size)return;
    const salt=hash(type),fold=v=>v.trim().toLowerCase(),goodValues=new Set([...good].map(fold));
    // The accessible/canvas prompt includes a round label as well as the question.
    const visible=prompt.toLowerCase()+' round 1 of 1. round 1 of 2. round 2 of 2. round 1 of 3. round 2 of 3. round 3 of 3.';
    const correct=ordered([...good].filter(v=>!visible.includes(fold(v))&&!f.path.toLowerCase().includes(fold(v))),salt)[0];
    if(!correct)return;
    // A second true import, symbol, or equivalent folder is never a decoy.
    // Keep decoys in the same category, drawn only from this scanned map.
    const decoys=xs=>ordered(xs.filter(v=>valid(v)&&!goodValues.has(fold(v))&&!prompt.toLowerCase().includes(fold(v))),salt+1);
    let candidates=decoys(universe).concat(decoys(backups));
    if(type==='lines'||type==='todos'){
      const n=Number(correct);
      if(!n)return; // Zero has no plausible relative-distance alternatives.
      candidates=candidates.filter(v=>{
        const gap=Math.abs(Number(v)-n)/n;
        return gap>=.1&&gap<=.4;
      });
      // When the map has counts on both sides, don't make the right count
      // stand out just by being the largest or the smallest.
      const lower=candidates.find(v=>Number(v)<n),upper=candidates.find(v=>Number(v)>n);
      if(lower&&upper)candidates=[lower,upper,...candidates];
    }
    const distinct=new Map();
    for(const v of candidates){
      if(!distinct.has(fold(v)))distinct.set(fold(v),v);
      if(distinct.size===3)break;
    }
    if(distinct.size===3){pool.push({type,prompt,good,options:ordered([correct,...distinct.values()],salt+2)});return true;}
  }
  // A guide is not a plausible Python import. Prefer paths from actual roads
  // between comparable languages, then other files of the answer's kind.
  const family=r=>{
    if(!r)return null;
    const lang=r.language;
    if(lang==='JavaScript'||lang==='TypeScript')return 'JS/TS';
    if(lang==='C'||lang==='C++')return 'C/C++';
    return valid(lang)?lang:null;
  };
  const familyAt=p=>family(a.lookup.get(p)?.f);
  function road(field,prompt){
    const good=list(f[field]).filter(p=>p!==f.path&&a.lookup.has(p));
    if(!good.length)return;
    const kinds=new Set(good.map(familyAt).filter(Boolean));
    const origin=family(f),witnessed=new Set(),inbound=field==='imported_by';
    const compatible=other.filter(p=>kinds.has(familyAt(p)));
    for(const row of files){
      if(inbound){
        if(kinds.has(family(row))&&list(row.imports).some(p=>origin&&familyAt(p)===origin))witnessed.add(row.path);
      }else if(origin&&family(row)===origin){
        for(const p of list(row.imports))if(kinds.has(familyAt(p)))witnessed.add(p);
      }
    }
    fact(field,prompt,good,compatible.filter(p=>witnessed.has(p)),compatible);
  }
  road('imports','Which file does this one import on the map?');
  road('imported_by','Which file imports this one on the map?');
  if(!exportsOf(f).some(valid)||!fact('export','Which name is recorded as an export here?',exportsOf(f),files.flatMap(exportsOf)))
    fact('symbol','Which declaration is recorded in this file?',names(f),files.flatMap(names));
  fact('subject','What is its latest recorded commit subject?',[latest.get(f.path)],[...latest.values()]);
  const count=n=>Number.isSafeInteger(n)&&n>=0?String(n):null;
  fact('todos','How many TODO / FIXME markers were recorded?',[count(f.todos)],files.map(r=>count(r.todos)));
  if(f.scanned_bytes==null)fact('lines','How many lines did the scan count?',[count(f.lines)],
    files.filter(r=>r.scanned_bytes==null).map(r=>count(r.lines)));
  // Prefer the structure of the code over a count. The file seed varies
  // questions within each group; counts with too few nearby facts are omitted.
  const rank={imports:0,imported_by:0,export:1,symbol:1,subject:2,todos:3,lines:3};
  pool.sort((x,y)=>rank[x.type]-rank[y.type]||
    noise(hash(x.type),1,o.s)-noise(hash(y.type),1,o.s));
  return pool.slice(0,3);
}
const roundPrompt=b=>'Round '+(b.round+1)+' of '+b.questions.length+'. '+b.question.prompt;

export { bossQuestions, guardian, roundPrompt };
