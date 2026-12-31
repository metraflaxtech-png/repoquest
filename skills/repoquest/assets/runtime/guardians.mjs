// Choose a guardian and build challenges solely from mapped repository facts.
import { hash, list, noise } from './shared.mjs';

// Hand-drawn plates. Keep the same species in the field guide and on the map.
const GUARDIANS=[
  {name:'Cinderwing',ink:'#3e263d',shadow:'#843956',body:'#df6857',light:'#ffc66f',spark:'#fff1b1',sky:'#412b43',rows:[
    '...h.....h....','...hh...hh....','...bbi.ibbb...','..ibbbbbbbbi..','.ibhebbbhebi.','ibbbbbbbbbbi..','ibbbllbbbbbi..','..iillllbi....','...ibllllbi...','..ibbbllbbbi..','.ibbbbllbbbi..','.ibbbbiibbbi..','..ibbi..ibbi..','..hhi...ihhi..']},
  {name:'Prism moth',ink:'#302948',shadow:'#675398',body:'#a57bd6',light:'#f5a9c8',spark:'#fff3a9',sky:'#332c52',rows:[
    '.h........h.','..hh....hh..','...hi..ih...','....ibbi....','...ibbbbi...','..ieebbeei..','...ibllbi...','....ihhi....','...ibllbi...','...ibhhbi...','....ibbi....','....ihhi....','.....ii.....']},
  {name:'Tide basilisk',ink:'#193847',shadow:'#287070',body:'#4bbbaa',light:'#a1e3aa',spark:'#ffdc84',sky:'#1c424e',rows:[
    '..h...h......','..hh..hh.....','..ibbbibi....','.ibbbbbbbbi..','ibbebbbbebi..','ibbbbllllbbi.','.iiilllllbbi.','....illlbbbi.','...ibllbbbi..','..ibbllbbi...','.ibbllbbbi...','.ibbbllbbbi..','..ibbbllbbbi.','...iiibbbbbi.','......iiiiii.']}
,
  {name:'Kiln tortoise',ink:'#3e323c',shadow:'#77504c',body:'#bb7954',light:'#f6bc75',spark:'#fff2af',sky:'#463841',rows:[
    '...........ihhi.........','...........ibbi.........','......iii.iilli.........','....iihhhihhhhhii.......',
    '...ihbbblbbbhbbbhi......','..ihbbblbbbhhbbbbbi.....','.ihhbhlbbblbbbhbbbbi....',
    '.ibbilbbbbibbbbhbbbi.ii.','ihbblbbbblbbbbblbbbiihhi','illllbbbblbbbbllllbbhhei',
    '.iblhbbblbhbbblhbbbbbbi.','..iiilllllllllliilllii..','...iblbi......iblbi.....',
    '..ihbbhi.....ihbbhi.....']},
  {name:'Folio owl',ink:'#302b40',shadow:'#68516a',body:'#be8b79',light:'#f4d6a2',spark:'#ffe782',sky:'#433646',rows:[
    '...ii...........ii...','...ihi.........ihi...','...ibhii.....iihbi...','....ibhhii.iihhbi....',
    '....ihhhhhhbhhhhi....','...ihbbeehbbheebhi...','...ihbiiihhbhiiihi...',
    '...ibhhhhblblhhhbi...','...ibblblbblblbbbi...','..ihbbllibblillbbhi..',
    '.ihbblibbihibbblbbhi.','ihbblibbblhlbbbilbbhi','ibblibbbblhlbbbilbbbi',
    '.ibiiihhbblbbhhiiibi.','..ii..ibbblbbbi...i..','......iibblbbii......',
    '.....ihhi...ihhi.....']},
  {name:'Frost hare',ink:'#324752',shadow:'#6f92a4',body:'#bacfc9',light:'#f6f2d7',spark:'#f3bb73',sky:'#344954',rows:[
    '.......ii......ii.....','......ihbi....ihbi....','......ihbbi..ihbi.....','......ihbli.ihbbi.....',
    '.......ibblihbbi......','........ibhhbbi.......','......iihhhbbbii......',
    '.....ihhhhbbbehbi.....','....ihhhhbbbbbbhhi....','..iihhhhbbblblhhhi....',
    '.ihhhbbbbbblllbi......','ihhhhbbbbbbllllbi.....','ibbbhbblbbbllblbi.....',
    '.illbbbiilllbbllbi....','..ibblbi....ibllbi....','..ihbbhii...ihhhhi....']},
  {name:'Copper millipede',ink:'#463747',shadow:'#88595a',body:'#c68759',light:'#efcc8e',spark:'#b6e8ca',sky:'#463744',rows:[
    '......h.................','.....hi....ih...........','.....bi...ihi...........',
    '...iihhhhhibi...........','..ihhebhbehbli..........','.ihhbbbhhbbbbi..........',
    '.ihbblllllbbbi..........','..illihhhlibbbi.........','.....ibhhblihbbi........',
    '....iblbhlbihbbbi.......','..hhbibbhbbiihhbbi......','...ii.ilbblbibhhbbi.....',
    '.....hilibblbiihhbbi....','......hiiibbbliibbblbi..','.........iiliiibbbbilhi.',
    '........hi..hi.iilii.ihi','...............hi..hi...']},
  {name:'Mossback colossus',ink:'#2d4042',shadow:'#536f69',body:'#94a18b',light:'#cbd698',spark:'#ffe6a3',sky:'#304548',rows:[
    '.......hii..h........','......ihhiiihi.......','.....ihhhhhbbi.......','.....ibhebebbi.......',
    '.....ibblillbi.......','...iiibbbllbbiii.....','..ihhhihhhhihhhbi....',
    '.ihhbbibhhbibbblbi...','ihbbblibbbblbbbblbi..','ibbbliiblhblibblbbi..',
    'illbbiibblblilliibi..','.iblbi.ibbblli.ibbbi.','..iii.iibbilii..iii..',
    '.....ibbbi.ibbi......','.....ibbli.iblli.....','....ihbblbiibbbli....',
    '....illllliilllli....']},
  {name:'Sundial heron',ink:'#26334c',shadow:'#536789',body:'#7ab0be',light:'#ead8a3',spark:'#ffe46f',sky:'#354760',rows:[
    '....ii................','.....ihhi.............','......ihhbii..........','......ibebhhiiiiiii...',
    '.......ibbbiihhhhhhi..','.........ibbi.........','.........ihbi.........','........ihbbi.........',
    '.....iiihbbbi.........','..iihbbbbllbi.........','ihhbbbblllbi..........','.iihhbbllbi...........',
    '...iihlbi.............','.....ibl..i...........','.....ih..ihi..........','.....ih.ih............',
    '.....ihi..............','.....ih...............','....ihhhi.............']},
  {name:'Saltglass ray',ink:'#462f55',shadow:'#805c92',body:'#cb8aab',light:'#f2c9be',spark:'#c2ffed',sky:'#54374e',rows:[
    '.ii.................ii.','.ihi...............ihi.','.ibhi.....i.......ihbi.',
    '.ibbhi...ihi.....ihbbi.','..ibbhiiihbhii.iihbbi..','..ibblhhbbbbbihhlbbbi..',
    '...ibllbbebebbbllbbi...','....ibllbbhbblllbbi....','.....iiilbhblliii......',
    '........iibbi..........','..........ihi..........','...........ihi.........',
    '............ibii.......','.............ibhi......','...............ihi.....']},
  {name:'Pennant knight',ink:'#30374b',shadow:'#626387',body:'#a6a3c2',light:'#efd792',spark:'#e58069',sky:'#403d57',rows:[
    '.......iiee.......i..','......ieehi.......hi.','.......ibbi.......hi.',
    '......ibhhbi......hi.','......iheehi......hi.','.......ibbi.......hi.',
    '...iiiiihhhiii....hi.','..ihhbhihbhhbbii..hi.','.ihblbhillblbbbhiiihi',
    '.ibhebhillblbi.ihihi.','.ibbhbhihhhbbi....hi.','..ibbhilibbbli....hi.',
    '...ibiiibblbbi....hi.','....i..iblilbi....hi.','......ihbi.ibli...hi.',
    '.....ihhhi.ihhhi..hi.']},
  {name:'Beacon medusa',ink:'#173e51',shadow:'#376c91',body:'#53a9bd',light:'#b0e9dc',spark:'#ffb76e',sky:'#254556',rows:[
    '.........ii.........','.......ihhhhi.......','.....ihhbbhbbi......','....ihbbhbbhbbi.....',
    '...ihbbhbbbbblbi....','..ihbbhbbebbeblbi...','.ihhbhhbbbbbbbllbi..',
    'ihhhhhhbhhhbhhhhbbi.','.iihiiillliiihiiii..','...ibi.ihbi..ibl....',
    '...ihi..ibi...ibi...','..ihi...ihi...ihi...','..iei..ihi.....ibi..',
    '...i...ieii....iei..','........ii......i...']}
];
const gaits=['beat','fan','coil','chimney','watch','listen','ripple','heave','peck','glide','salute','pulse'];
GUARDIANS.forEach((g,i)=>{g.gait=gaits[i];});
function preferred(o){
  const p=o.f.path.toLowerCase(),base=p.split('/').pop(),role=o.role;
  // Use the job recorded by the path before a generic size-based castle.
  // A large test or parser doesn't turn into the same golem as a large engine.
  if(role==='lab'||/(?:^|[./_-])(?:tests?|specs?|__tests__|benchmarks?)(?:[./_-]|$)/.test(p))return GUARDIANS[5];
  if(role==='library'||/^(?:Markdown|Text)$/.test(o.f.language)||/(?:^|\/)(?:docs?|documentation|guides?)(?:\/|$)/.test(p))return GUARDIANS[4];
  if(role==='forge'||/^(?:Config|Make|Docker|JSON|YAML|TOML|CMake)$/.test(o.f.language)||/(?:^|[./_-])(?:build|config|workflow|setup)(?:[./_-]|$)/.test(p))return GUARDIANS[3];
  if(/(?:pars(?:e|er|ing)|compil(?:e|er)|tokeni[sz]|codec|serializ|grammar|syntax|lexer|tokenizer|decode|encode)/.test(base))return GUARDIANS[6];
  if(role==='market'||/(?:^|[./_-])(?:http|network|routes?|router|urls?|clients?|requests?|proxy|transport)(?:[./_-]|$)/.test(p))return GUARDIANS[2];
  if(/(?:^|[./_-])(?:ui|views?|widgets?|templates?|render(?:er)?|components?|pages?)(?:[./_-]|$)/.test(p))return GUARDIANS[1];
  if(role==='tower'||/^(?:main|cli|index|app|__main__|entry|server)\.[^.]+$/.test(base))return GUARDIANS[0];
  if(/(?:cron|schedul|timer|clock|date(?:time)?|interval)/.test(base))return GUARDIANS[8];
  if(/(?:schema|model|query|database|stor(?:e|age)|cache)/.test(base))return GUARDIANS[9];
  if(/(?:command|option|argument|prompt|shell|terminal)/.test(base))return GUARDIANS[10];
  if(/(?:event|stream|listen|socket|signal|channel|dispatch)/.test(base))return GUARDIANS[11];
  return GUARDIANS[7];
}
function guardian(o){return o.species||preferred(o);}
// Award the strongest semantic matches first so a generic engine cannot
// take the parser's millipede. Resolve ties without locale or traversal order.
function assignGuardians(objects){
  const order=[...objects].sort((a,b)=>Number(preferred(a)===GUARDIANS[7])-Number(preferred(b)===GUARDIANS[7])||
    (a.f.path<b.f.path?-1:a.f.path>b.f.path?1:0)),used=new Set();
  const affinity={Python:[4,10,5],JavaScript:[11,2,1],TypeScript:[1,10,9],Rust:[6,3,10],
    Go:[11,2,8],C:[3,7,8],'C++':[7,6,8],Ruby:[9,4,0],Java:[10,9,3]};
  const district=[[7,10],[5,8],[4,9],[3,6],[1,11],[0,10],[2,9]];
  for(const o of order){
    if(used.size===GUARDIANS.length)used.clear();
    const role=preferred(o),lang=Object.hasOwn(affinity,o.f.language)?affinity[o.f.language]:[],bio=district[o.r.bio]||[],
      heavy=(o.f.bytes||0)>131072||(o.f.lines||0)>=900,seed=hash(o.f.path);
    let best=-Infinity;
    for(const [i,g] of GUARDIANS.entries()){
      if(used.has(g))continue;
      const score=(g===role?100:0)+(lang.includes(i)?10-lang.indexOf(i):0)+(bio.includes(i)?6:0)+
        ((heavy?[7,3,6,10]:[1,5,8,11]).includes(i)?4:0)+noise(i,93,seed)/4294967296;
      if(score>best){best=score;o.species=g;}
    }
    used.add(o.species);
  }
}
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

function tourChallenges(a,world){
  const latestSubject=new Map();
  for(const v of list(world.history&&world.history.last_changed)){
    if(v&&a.lookup.has(v.path)&&typeof v.subject==='string'&&v.subject.trim()&&[...v.subject].length<=100&&!/[\x00-\x1f\x7f]/.test(v.subject)&&!latestSubject.has(v.path))
      latestSubject.set(v.path,v.subject);
  }
  // Only wardens with an honest four-way challenge appear on this map.
  const challenges=new Map(),compared=new Set(a.guardians);
  for(const o of a.guardians){
    const rows=bossQuestions(a,o,latestSubject);
    if(rows.length)challenges.set(o.f.path,rows);else a.guardians.delete(o);
  }
  // The largest files can lack a defensible four-way question. Refill a
  // large atlas with other first-party lodges only when there is observed
  // dependency, declaration, history or count evidence for a real encounter.
  const target=a.guardianFloor||0;
  if(challenges.size<target){
    const represented=new Set([...a.guardians].map(o=>o.r.key));
    const degree=o=>list(o.f.imports).length+list(o.f.imported_by).length;
    const candidates=list(a.guardianCandidates).filter(o=>!compared.has(o)).sort((p,q)=>
      Number(represented.has(p.r.key))-Number(represented.has(q.r.key))||degree(q)-degree(p)||
      (q.f.bytes||0)-(p.f.bytes||0)||(p.f.path<q.f.path?-1:p.f.path>q.f.path?1:0));
    for(const o of candidates){
      const rows=bossQuestions(a,o,latestSubject);if(!rows.length)continue;
      challenges.set(o.f.path,rows);a.guardians.add(o);
      if(challenges.size>=target)break;
    }
  }
  // Only the actual playable set receives unique species. The map and
  // encounters now share the same allocation, including replacement lodges.
  assignGuardians(a.guardians);
  return {latestSubject,challenges};
}
export { GUARDIANS, assignGuardians, bossQuestions, guardian, roundPrompt, tourChallenges };
