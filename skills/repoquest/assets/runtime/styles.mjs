// Language palettes, building roles and deterministic keeper costumes.
import { hash, leaf, noise } from './shared.mjs';

// Keeper costumes are selected from independent parts of the path hash.
// Their designs are decoration, not claims about the file or its author.
const SKIN=[['#e1a773','#ffdaab'],['#b97b54','#e6b483'],['#925d45','#c18a64'],['#e3bba0','#ffebc9'],['#ac7959','#e0a976']];
const HAIR=['#45313b','#72503c','#ac7954','#d7b374','#657178','#a14c42'];
const CLOTHES=[['#744f81','#b68fb0','#533c67'],['#2f7470','#88c5ab','#275851'],['#a04c48','#f0a37c','#713c46'],
  ['#3d658f','#93bdd4','#29496a'],['#96743b','#e5c57b','#695832'],['#526b43','#c0d38e','#3a5238'],
  ['#82543a','#e3a46c','#543a37'],['#56617b','#98a9c2','#404960'],['#9c5b64','#e5a3b4','#713b50'],['#ae673d','#f1bb67','#82513b']];
const HEADS=[
  ['....iiii....','...iuuuui...','..iuuuuuui..','..iuffffui..'], // cropped hair
  ['....iiii....','...iuuuui...','..iuuuuuui..','.iuuffffuui.'], // long locks
  ['....iiii....','..iuuuuuui..','.iuiuuuiuui.','.iuuffffuui.'], // curls
  ['....iiii....','...irrrri...','..irraarri..','.iiiiiiaaii.'], // cap
  ['...iiiiii...','..irrrrrri..','..irraaari..','iiiiiiiiiiii'], // sun hat
  ['.....ii.....','....irri....','...irrrri...','..iriiirri..'], // pointed hood
  ['...ii..ii...','..iuuiiuui..','..iuuuuuui..','..iuffffui..'], // tied hair
  ['...iiiiii...','..irraaari..','..irrrrrri..','..iaaaaaai..']  // knit hat
];
// Seven rows below the head: a wool poncho, overalls, a field coat,
// a belted tunic and a short jacket. They differ even in silhouette.
const BODIES=[
  ['..irrrrri...','.irrarrrri..','irrrarrssri.','irrrscccsri.','..ibbiibbi..','...ib..bi...','..ibb..bbi..'],
  ['...irrrri...','..irararri..','..ifraacfi..','...icccci...','...iccici...','...ibiibi...','..ibbiibbi..'],
  ['...irrrri...','..isarrrsi..','..iscrrcsi..','..irrrraai..','.irrrissssi.','...ibiibi...','..ibbiibbi..'],
  ['...irraai...','..iraarrsi..','..iffrrfsi..','...iggggi...','..irrrssri..','...ib..bi...','..ibb..bbi..'],
  ['..iirrrrii..','.irrrraarri.','.isrrrrrssi.','..ifggggfi..','...ib..bi...','..ibb..bbi..']
];
function costume(s){
  const n=k=>noise(k,76,s);
  return {skin:SKIN[n(1)%SKIN.length],hair:HAIR[n(2)%HAIR.length],cloth:CLOTHES[n(3)%CLOTHES.length],
    head:n(4)%HEADS.length,body:n(5)%BODIES.length,prop:n(6)%8,idle:n(7)%4,phase:(n(8)%100)/100,locks:n(9)%3};
}
// A language sets the masonry/roof and roof silhouette; a file's name
// chooses an architectural role. The result is a pictorial legend only.
// Colors remain distinct in the Night palette instead of turning grey.
const LANGUAGE_STYLES={
  Python:['#344b77','#567da6','#efc671','gable'], JavaScript:['#8a6337','#cda848','#ffe18a','shed'],
  TypeScript:['#315e7c','#498eab','#9ed7cf','stepped'], Go:['#27686f','#52a9a9','#b0d9c8','terrace'],
  Rust:['#753f36','#b45d44','#efad76','saw'], Java:['#7d4242','#bf5d52','#eeb58d','cupola'],
  Ruby:['#884052','#c86d82','#f3b5b4','hip'], PHP:['#59517f','#897fb4','#c1b6df','arched'],
  C:['#455777','#819bb7','#bad4dd','flat'], 'C++':['#3d667c','#6a96b2','#d4dce1','cross'],
  'C#':['#5a437a','#967eb0','#dbc6e2','spire'], Shell:['#4d6751','#7da17c','#c0d49b','shed'],
  Kotlin:['#5c4388','#be75aa','#f3b37b','saw'], Swift:['#8c4934','#dc8050','#ffca8b','hip'],
  Scala:['#8b3f46','#d66a64','#f8c5a8','stepped'], Dart:['#235b83','#4b9ca9','#9bdad3','cupola'],
  Lua:['#35427f','#6b7daa','#e1d2ad','dome'], Elixir:['#674672','#9477a3','#cfb5e5','spire'],
  Haskell:['#66507a','#a68ab3','#dec1d3','cross'], Julia:['#5c534a','#a77692','#c4d791','cupola'],
  R:['#46667e','#80a1b8','#d3e4df','arched'], Zig:['#77552f','#bd984a','#f0ce74','saw'],
  HTML:['#9d513e','#da875b','#ffc88e','gable'], CSS:['#3b6d83','#6b9db6','#b2d5d9','terrace'],
  Vue:['#3c6b56','#79ac79','#c5d7a2','hip'], Svelte:['#aa5437','#de8856','#f4bc85','spire'],
  Markdown:['#3e696b','#72978f','#e9d2a1','gable'], Text:['#70634a','#b3996c','#efdcac','hip'],
  YAML:['#696d45','#a0a472','#e6d6a4','flat'], JSON:['#8a7250','#d0a75b','#f3d68f','shed'],
  TOML:['#687a50','#89a369','#c5d19c','stepped'], XML:['#926140','#d19b74','#ebceaa','arched'],
  SQL:['#4a6c73','#6e9fa9','#cadfca','cupola'], Config:['#77766c','#aaa18b','#dbcc9d','flat'],
  Make:['#584b44','#9e8162','#deba89','saw'], Docker:['#385f86','#739bbf','#c2d7e4','terrace'],
  CMake:['#4b6b67','#a0836b','#d0c799','cross']
};
// Roofs mark individual file languages; the climate covers the whole map.
function province(name,tree,landmark,texture,weather,colors){
  const [turf,shadow,leaf,crown,tip,rock,stone,timber,sea,wave,path]=colors.split(' ');
  return {name,tree,landmark,texture,weather,turf,shadow,leaf,crown,tip,rock,stone,timber,sea,wave,path};
}
const PROVINCES={
  steppe:province('Saffron Steppe','fir','windmill','furrows','pollen',
    '#ceb778 #b09260 #795d48 #ad8450 #edc57c #b89471 #ecd3a1 #84583c #527a80 #8ac2bb #e7ca8c'),
  terraces:province('Jade Terraces','fir','pagoda','terraces','rain',
    '#74aa93 #528a79 #285e59 #3a816e #a6c99b #62928c #a3c8a5 #665e4e #305e68 #8dc3b2 #c8cf9a'),
  cloud:province('Cirrus Heights','fruit','skyport','cloud','wind',
    '#a1c5d6 #86a3be #536b8c #7895b1 #d9e2d5 #869cb9 #dce4e1 #686e87 #546c98 #bbd9ed #e3d2b3'),
  theatre:province('Amethyst Vale','fruit','amphitheatre','mosaic','dusk',
    '#b1a1bf #8f7b9f #514b71 #786283 #d5a9ba #917f9c #d4b6c4 #76596b #55597c #ada0c1 #e1bbab'),
  estuary:province('Mangrove Delta','willow','lighthouse','tidal','mist',
    '#a2b458 #829542 #3e643c #6d8b46 #d2d473 #94a371 #dad8a0 #7d6849 #41846e #b0d2a1 #d7c482'),
  mesa:province('Ember Mesa','juniper','furnace','strata','embers',
    '#c58768 #a26657 #754f4c #a16851 #dfa26f #a56756 #efba8e #73494b #6e5263 #ae8889 #e2b188'),
  glacier:province('Frostbound Range','fir','icefort','fissures','snow',
    '#cbd7d2 #a2b8bc #526c76 #7a959b #e8e7dc #83989f #edf1e6 #63757c #4c7185 #a4c8da #aebbbc'),
  quay:province('Indigo Quays','willow','harbor','planks','squall',
    '#739db1 #587f94 #3d5c76 #5b8192 #a2c2bc #788e9d #c5c7b6 #6f6260 #36576e #88b6c8 #ccaf90')
};
// The landscape is an identity-seeded choice of climate, gently biased by
// measured extension bytes. Keep the seed stable so changing GitHub's
// language label, display capitalization, file order, or revision alone
// cannot reshuffle an atlas. The whole-tree profile precedes browser reads;
// a stand-alone gallery has its immutable scanned-file bytes instead.
const landscapes=Object.values(PROVINCES),landscapeSalt=70776;
const extensionAffinities=[
  [/^\.(?:py|rb|lua|ex|exs|hs)$/, [0,1]],
  [/^\.(?:ts|tsx|mts|cts)$/, [2,3]],
  [/^\.(?:js|jsx|mjs|cjs|html|css|vue|svelte|dart|php)$/, [3,4]],
  [/^\.(?:rs|zig|swift|scala)$/, [5]],
  [/^\.(?:c|h|cc|hh|cpp|cxx|hpp|hxx|cs)$/, [6]],
  [/^\.(?:go|java|kt|kts|sql|r|jl)$/, [7]]
];
const extension=p=>String(p).toLowerCase().match(/\.[a-z0-9_+~-]{1,32}$/)?.[0]||'';
function publicHabitat(files,repo){
  const id=String(repo.github?.repository||repo.name||'').toLowerCase(),seed=hash(id),weights=new Float64Array(landscapes.length);
  const census=Array.isArray(repo.extension_bytes)?repo.extension_bytes:files.map(f=>[extension(f.path),f.bytes]);
  let total=0;
  for(const row of census){
    if(!Array.isArray(row)||row.length!==2)continue;
    const [ext,n]=row;
    if(typeof ext!=='string'||!Number.isSafeInteger(n)||n<=0)continue;
    total+=n;
    const match=extensionAffinities.find(([rule])=>rule.test(ext));
    if(match)for(const i of match[1])weights[i]+=n;
  }
  let chosen=0,best=-1;
  for(let i=0;i<landscapes.length;i++){
    // The byte preference is deliberately bounded: it influences climate
    // without giving a large generated file the power to recolor every district.
    const rank=noise(i,landscapeSalt,seed)/4294967296+.16*(total?weights[i]/total:0);
    if(rank>best){best=rank;chosen=i;}
  }
  return landscapes[chosen];
}

function habitat(files,repo){
  if(repo&&(repo.github||Object.hasOwn(repo,'primary_language')||repo.extension_bytes))return publicHabitat(files,repo);
  const families=[['Python','Ruby','Lua','Elixir','Haskell'],['TypeScript','JavaScript','CSS','HTML','Vue','Svelte','Dart','PHP'],
    ['Rust','Zig','Swift','Scala'],['C','C++','C#'],['Go','Java','Kotlin','SQL','R','Julia']];
  const fixed=[null,null,PROVINCES.mesa,PROVINCES.glacier,PROVINCES.quay];
  const counts=new Map(),paths=[];
  for(const f of files){
    if(!f.language)continue;
    const path=f.path.toLowerCase(),aux=/(?:^|\/)(?:tests?|docs?|examples?|fixtures?|vendor|__tests__)(?:\/|$)/.test(path);
    counts.set(f.language,(counts.get(f.language)||0)+(aux?1:4));
    if(!aux)paths.push(path);
  }
  const rank=langs=>langs.reduce((n,l)=>n+(counts.get(l)||0),0);
  let family=0;
  for(let i=1;i<families.length;i++)if(rank(families[i])>rank(families[family]))family=i;
  if(family===0)return paths.some(p=>/(?:^|\/)(?:db|models?|orm|templates?|migrations?|forms?|admin)(?:[./_]|$)/.test(p))?PROVINCES.terraces:PROVINCES.steppe;
  if(family===1){
    if((counts.get('TypeScript')||0)>(counts.get('JavaScript')||0)||
      paths.some(p=>/(?:^|\/)(?:app-router|pages-router|server\/app-render|build\/webpack)\b/.test(p)))return PROVINCES.cloud;
    if(paths.some(p=>/(?:^|\/)(?:packages|components|renderer|reconciler|jsx)(?:\/|[-.])/.test(p)))return PROVINCES.theatre;
    return PROVINCES.estuary;
  }
  return fixed[family];
}
const blend=(a,b,q)=>{
  const x=parseInt(a.slice(1),16),y=parseInt(b.slice(1),16);
  let n=0;for(const k of [16,8,0])n|=Math.round(((x>>k)&255)*(1-q)+((y>>k)&255)*q)<<k;
  return '#'+n.toString(16).padStart(6,'0');
};
const provincePalettes=new WeakMap();
function provincePalette(l,p){
  if(!l||p.province===l)return p;
  let cache=provincePalettes.get(l);if(!cache){cache=new WeakMap();provincePalettes.set(l,cache);}
  if(cache.has(p))return cache.get(p);
  const native=p.sea==='#2d7580',q=native?1:p.sea==='#213958' ? .22 : .42;
  const mix=(key,color)=>blend(p[key],color,q);
  const result={...p,native,province:l,sea:mix('sea',l.sea),wave:mix('wave',l.wave),foam:mix('foam',l.stone),
    shade:mix('shade',l.leaf),cliff:mix('cliff',l.rock),sand:mix('sand',l.stone),leaf:mix('leaf',l.leaf),
    crown:mix('crown',l.crown),tip:mix('tip',l.tip),path:mix('path',l.path),pathLight:mix('pathLight',blend(l.path,'#fff2ce',.37)),
    pathDark:mix('pathDark',blend(l.path,l.timber,.42)),
    grass:p.grass.map((c,i)=>blend(c,l.turf,q*(i===0?1:.66))),
    grassDark:p.grassDark.map((c,i)=>blend(c,l.shadow,q*(i===0?1:.68)))};
  cache.set(p,result);return result;
}
const UNKNOWN_STYLE=['#665345','#a68d72','#dfc58e','gable'];
// A prefix tells us how much code we read, not how large the file is.
// Use the tree's measured blob size for outsized landmarks; ordinary
// lodges keep the familiar line-count scale. Never extrapolate line counts.
const largeLodge=f=>Number.isSafeInteger(f.bytes)&&f.bytes>128*1024;
const compareSize=(f,g)=>Number(largeLodge(g))-Number(largeLodge(f))||
  (largeLodge(f)?g.bytes-f.bytes:(g.lines||0)-(f.lines||0));
function structure(f){
  const p=f.path.toLowerCase(),name=leaf(p),stem=name.replace(/\.[^.]+$/,'');
  if(largeLodge(f))return 'castle';
  if(/(?:^|\/)(?:deprecated|obsolete|legacy)(?:[\/_.-]|$)/.test(p))return 'ruin';
  if(f.lines>=450)return 'castle';
  if(/^(?:main|index|app|cli|__main__|entry|server)$/.test(stem))return 'tower';
  if(/(?:^|[/_.-])(?:test|tests|spec|specs|__tests__|bench|benches|benchmark|benchmarks)(?:[\/_.-]|$)/.test(p)||/^test_/.test(name))return 'lab';
  if(/^(?:Make|Docker|CMake|Config|JSON|YAML|TOML)$/.test(f.language)||/(?:^|[\/_.-])(?:config|configs|build|setup|ci|workflow|workflows)(?:[\/_.-]|$)|^(?:makefile|dockerfile|gemfile|rakefile)$/.test(p))return 'forge';
  if(/^(?:Markdown|Text)$/.test(f.language)||/(?:^|\/)(?:docs?|documentation|guides?|manual)(?:\/|$)/.test(p))return 'library';
  if(/(?:^|[\/_.-])(?:api|apis|endpoint|endpoints|routes?|router|routers|rest|handlers?)(?:[\/_.-]|$)/.test(p))return 'market';
  return 'house';
}

export { habitat, provincePalette, largeLodge, compareSize, BODIES, HEADS, LANGUAGE_STYLES, UNKNOWN_STYLE, costume, structure };
