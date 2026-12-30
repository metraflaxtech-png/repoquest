// Language palettes, building roles and deterministic keeper costumes.
import { leaf, noise } from './shared.mjs';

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
// The trees, rocks and settlement materials come from the language mix of
// the files actually mapped. Two projects with the same mix share a landscape;
// names and hosts aren't used as shortcuts. Biomes still follow folder roles.
const HABITATS={
  highland:{name:'Highland',tree:'fir',turf:'#889f83',shadow:'#658574',leaf:'#365e57',crown:'#578268',tip:'#a2b88a',rock:'#8599a0',stone:'#b2b9ac',timber:'#6c6961'},
  orchard:{name:'Amber',tree:'fruit',turf:'#b8b066',shadow:'#929451',leaf:'#58703f',crown:'#87a554',tip:'#c1cf6c',rock:'#b5a378',stone:'#e9cb9b',timber:'#975d45'},
  upland:{name:'Copper',tree:'juniper',turf:'#ad9e76',shadow:'#8f8967',leaf:'#3b6a65',crown:'#689486',tip:'#a6c5a4',rock:'#ad8372',stone:'#d4b194',timber:'#875b4d'},
  marsh:{name:'River',tree:'willow',turf:'#8cae86',shadow:'#719383',leaf:'#346e63',crown:'#5c9a77',tip:'#a1c598',rock:'#88a29a',stone:'#c5c2a1',timber:'#716248'}
};
function habitat(files){
  const votes={highland:0,orchard:0,upland:0,marsh:0};
  for(const f of files){
    if(/^(?:Python|Ruby|Lua|Elixir|Haskell)$/.test(f.language))votes.highland++;
    if(/^(?:TypeScript|JavaScript|CSS|HTML|Vue|Svelte|Dart|PHP)$/.test(f.language))votes.orchard++;
    if(/^(?:Rust|C|C[+][+]|C#|Zig|Swift|Scala)$/.test(f.language))votes.upland++;
    if(/^(?:Go|Java|Kotlin|SQL|R|Julia)$/.test(f.language))votes.marsh++;
  }
  return HABITATS[Object.keys(votes).reduce((a,b)=>votes[a]>=votes[b]?a:b)];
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

export { habitat, largeLodge, compareSize, BODIES, HEADS, LANGUAGE_STYLES, UNKNOWN_STYLE, costume, structure };
