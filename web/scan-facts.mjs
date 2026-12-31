import {ImportRoots} from './import-roots.mjs';
// Deterministic world schema v1. Mirrored by skills/repoquest/scripts/scan.py.
// This module is pure: no DOM, network, filesystem, source evaluation or timestamps.
const types = {
  Python:'py pyi',JavaScript:'js jsx mjs cjs',TypeScript:'ts tsx mts cts',Go:'go',Rust:'rs',
  Java:'java',Ruby:'rb',PHP:'php',C:'c h','C++':'cpp cc cxx hpp hh hxx','C#':'cs',Shell:'sh bash zsh',
  Kotlin:'kt kts',Swift:'swift',Scala:'scala',Dart:'dart',Lua:'lua',Elixir:'ex exs',Haskell:'hs',
  Julia:'jl',R:'r',Zig:'zig',HTML:'html htm',CSS:'css scss less',Vue:'vue',Svelte:'svelte',
  Markdown:'md markdown',Text:'txt rst adoc',YAML:'yml yaml',JSON:'json',TOML:'toml',XML:'xml',
  SQL:'sql',Config:'ini cfg conf properties'
};
const ext = new Map(Object.entries(types).flatMap(([lang,list])=>list.split(' ').map(x=>[x,lang])));
const names = new Map(Object.entries({makefile:'Make',dockerfile:'Docker',license:'Text',copying:'Text',
  readme:'Text',changelog:'Text','go.mod':'Config','go.work':'Config',gemfile:'Ruby',rakefile:'Ruby','cmakelists.txt':'CMake',justfile:'Make'}));
const wordset = s=>new Set(s.split(' '));
const skipDirs=wordset('node_modules vendor vendors target build dist out coverage __pycache__ env venv bower_components site-packages third_party generated');
const skipFiles=wordset('package-lock.json npm-shrinkwrap.json composer.lock cargo.lock yarn.lock pnpm-lock.yaml go.sum poetry.lock uv.lock world.json lore.json repoquest.html');
const secret=/(?:^|[._-])(?:credentials?|secrets?|passwords?|private[-_]?keys?|service[-_]?account|id_rsa|id_ed25519)(?:[._-]|$)/i;
const invalidPath=/[\x00-\x1f\x7f\\:\uD800-\uDFFF]/u;
export function compare(a,b) {
  if (a===b) return 0;
  // Native UTF-16 ordering agrees with code-point ordering for BMP strings.
  // Keep Python's code-point order when either value contains a surrogate.
  if(!/[\uD800-\uDFFF]/.test(a)&&!/[\uD800-\uDFFF]/.test(b))return a<b?-1:1;
  const A=a[Symbol.iterator](),B=b[Symbol.iterator]();
  for (;;) {
    const x=A.next(),y=B.next();
    if(x.done || y.done) return x.done ? -1 : 1;
    const d=x.value.codePointAt(0)-y.value.codePointAt(0); if(d) return d;
  }
}
export function eligible(path) {
  if(typeof path!=='string'||!path||(path.length>1024&&[...path].length>1024)||invalidPath.test(path)) return null;
  const parts=path.split('/');
  if(parts.some(p=>!p||p==='.'||p==='..'||(p.length>255&&[...p].length>255)||(p.startsWith('.')&&p!=='.github')||skipDirs.has(p.toLowerCase())||secret.test(p))) return null;
  const base=parts[parts.length-1].toLowerCase();
  if(skipFiles.has(base)||/\.(?:min|bundle)\.(?:js|css)$/.test(base)) return null;
  return names.get(base)||ext.get(base.includes('.')?base.slice(base.lastIndexOf('.')+1):'')||null;
}
// Ordinary repositories keep authored gallery pages, even at these same paths.
const layoutMarkers=['skills/repoquest/assets/template.html','examples/sources.json','web/gallery.json'];
const generatedManifests=new Set(['web/gallery.json','media/capture-manifest.json','media/legend/sources.json','media/star-history.json']);
export function repoquestLayout(paths){
  const missing=new Set(layoutMarkers);
  for(const path of paths)if(missing.delete(path)&&missing.size===0)return true;
  return false;
}
export function generatedOutput(path){
  return generatedManifests.has(path)||/^web\/worlds\/[a-z0-9]+(?:-[a-z0-9]+)*\/index[.]html$/.test(path);
}
const hashLang=wordset('Python Ruby PHP Shell YAML TOML Make Docker Config R Julia Elixir');
const slashLang=wordset('JavaScript TypeScript Go Rust Java PHP C C++ C# Kotlin Swift Scala Dart Zig JSON Vue Svelte');
const dashLang=wordset('SQL Lua Haskell'), htmlLang=wordset('HTML XML Markdown Vue Svelte');
const backticks=wordset('JavaScript TypeScript Go Ruby Shell'), longLang=wordset('Ruby JavaScript TypeScript Go');
function lex(source,lang) {
  const clean=[],mask=[]; let state='',end='',todos=0,depth=0;
  const quotes=backticks.has(lang)?"'\"\x60":"'\"";
  function count(s){todos+=(s.match(/\b(?:TODO|FIXME)\b/g)||[]).length}
  for(const line of source.split('\n')){
    let i=0,out='',bare='';
    while(i<line.length){
      const c=line[i];
      if(state==='comment'){
        let j=i;
        if(lang==='Rust'){
          while(j<line.length&&depth){
            if(line.startsWith('/*',j)){depth++;j+=2}
            else if(line.startsWith('*/',j)){depth--;j+=2}
            else j++;
          }
        }else{j=line.indexOf(end,i);j=j<0?line.length:j+end.length;}
        const seg=line.slice(i,j);count(seg);out+=' '.repeat(j-i);bare+=' '.repeat(j-i);if(lang==='Rust'?!depth:seg.endsWith(end))state='';i=j;
      } else if(state==='quote'||state==='raw'){
        let j=i;while(j<line.length){if(line.startsWith(end,j)){j+=end.length;state='';break}j+=state==='quote'&&line[j]==='\\'?2:1}
        out+=' '.repeat(j-i);bare+=' '.repeat(j-i);i=j;
      } else if((hashLang.has(lang)&&c==='#')||(slashLang.has(lang)&&line.startsWith('//',i))||(dashLang.has(lang)&&line.startsWith('--',i))){
        count(line.slice(i));break;
      } else if(((slashLang.has(lang)||lang==='CSS')&&line.startsWith('/*',i))||(htmlLang.has(lang)&&line.startsWith('<!--',i))){
        end=line.startsWith('<!--',i)?'-->':'*/';state='comment';depth=1;const len=end==='-->'?4:2;i+=len;out+=' '.repeat(len);bare+=' '.repeat(len);
      } else if(quotes.includes(c)){
        const raw=lang==='Rust'&&c==='"'?/(?:^|[^A-Za-z0-9_])(?:[bc]?r)(#{0,255})$/.exec(line.slice(Math.max(0,i-259),i)):null;
        end=raw?'"'+raw[1]:lang==='Python'&&line.startsWith(c.repeat(3),i)?c.repeat(3):c;
        let j=i+(raw?1:end.length);
        while(j<line.length&&!line.startsWith(end,j))j+=!raw&&line[j]==='\\'?2:1;
        if(j<line.length){j+=end.length;out+=end.length===1?line.slice(i,j):' '.repeat(j-i)}
        else {j=line.length;out+=' '.repeat(j-i);if(raw)state='raw';else if(end.length===3||c==='\x60'||(lang==='Rust'&&c==='"')||(longLang.has(lang)&&line.endsWith('\\')))state='quote'}
        bare+=' '.repeat(j-i);i=j;
      } else {
        let j=i+1;while(j<line.length&&!"'\"\x60/#-<".includes(line[j]))j++;
        const seg=line.slice(i,j);out+=seg;bare+=seg;i=j;
      }
    } if(strip(out)){clean.push(out);mask.push(bare)}
  }
  return {clean,mask,todos,...(lang==='Go'?{constrained:/^\s*\/\/(?:go:build|\s*\+build)\s/m.test(source)}:{})};
}
// Python parser patterns use re.ASCII for declarations and most import statements.
// JS's \s includes NBSP and other Unicode spaces: preserve the source scanner's contract.
const asciiCache=new Map();
function ascii(re){
  const key=re.source+' / '+re.flags;
  if(!asciiCache.has(key))asciiCache.set(key,new RegExp(re.source.split('\\s').join('[\\x09-\\x0d\\x20]').split('(.+)').join('([^\\n]+)'),re.flags));
  return asciiCache.get(key);
}
const pythonSpace='[\\u0009-\\u000d\\u001c-\\u0020\\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
const plainPyImport = new RegExp('^'+pythonSpace+'*import'+pythonSpace+'+([^\\n]+)');
const strip=s=>s.replace(/^[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/g,'');
const declaration = {
  Python:[[/^\s*(?:async\s+)?def\s+([a-zA-Z_]\w*)\b/,'function'],[/^\s*class\s+([a-zA-Z_]\w*)\b/,'class']],
  JavaScript:[[/\b(?:function\s*\*?\s*|class\s+)([a-zA-Z_]\w*)\b/,'js']],
  TypeScript:[[/\b(function|class|interface|enum)\s+([a-zA-Z_]\w*)\b/,'capture']],
  Go:[[/^\s*func\s+(?:\([^)]*\)\s*)?([a-zA-Z_]\w*)\b/,'function'],[/^\s*type\s+([a-zA-Z_]\w*)\b/,'type']],
  Rust:[[/\b(fn|struct|enum|trait|mod)\s+([a-zA-Z_]\w*)\b/,'capture']],
  Ruby:[[/^\s*(def|class|module)\s+(?:self\.)?([a-zA-Z_]\w*)\b/,'capture']],
  C:[[/^\s*(?:(?:static|inline|extern|const)\s+)*(?:void|int|char|long|short|double|float|unsigned|size_t|bool)\s+\**([a-zA-Z_]\w*)\s*\(/,'function']]
};
for(const lang of ['Java','C#','C++','PHP'])declaration[lang]=[[/\b(class|interface|enum|struct|trait|function)\s+([a-zA-Z_]\w*)\b/,'capture']];
function symbols(lines,lang) {
  const result=[],seen=new Set();
  for(const line of lines)for(const [pattern,mode] of declaration[lang]||[]){
    const m=ascii(pattern).exec(line);if(!m)continue;
    const kind=mode==='capture'?({def:'function',fn:'function',mod:'module'}[m[1]]||m[1]):mode==='js'?(m[0].startsWith('class')?'class':'function'):mode;
    const name=mode==='capture'?m[2]:m[1],key=kind+' '+name;
    if(!seen.has(key)){seen.add(key);result.push({name,kind});if(result.length===32)return result}
  }return result;
}
// Mirror the bounded, conservative file notes used by the local scanner.
function headerSummary(source, lang) {
  let prefix=Array.from(source.slice(0,6144)).slice(0,3072).join('');
  if(prefix.length<source.length)prefix=prefix.slice(0,prefix.lastIndexOf('\n')+1);
  const lines=prefix.split('\n').slice(0,24), blank=s=>/^[ \t]*$/.test(s);
  while(lines.length&&(blank(lines[0])||lines[0].startsWith('#!')||
    (lang==='Python'&&/^#.*coding[:=]/.test(lines[0]))))lines.shift();
  if(!lines.length)return null;
  function paragraph(body){
    let parts=body.replace(/^[ \t\n]+|[ \t\n]+$/g,'').split('\n').map(s=>s.replace(/^[ \t]+|[ \t]+$/g,''));
    if(parts.length>=3&&/^[~=-]{3,}$/.test(parts[1])){parts=parts.slice(2);while(parts.length&&!parts[0])parts.shift();}
    const selected=[];
    for(const part of parts.slice(0,4)){if(!part)break;selected.push(part);if(/[.!?](?: +|$)/.test(part))break;}
    if(parts[selected.length]&&selected.length&&!/[.!?](?: +|$)/.test(selected[selected.length-1]))return '';
    return selected.join(' ');
  }
  function commentParagraph(pattern){
    const body=[];
    for(const line of lines){const m=pattern.exec(line);if(!m)break;body.push(line.slice(m[0].length))}
    return paragraph(body.join('\n'));
  }
  let row=lines[0];
  if(lang==='Python'){
    let i=0;while(i<lines.length&&(blank(lines[i])||lines[i].startsWith('#')))i++;
    const first=lines[i]||'', q=/^(?:[uUrR])?('{3}|"{3})/.exec(first);
    if(q){
      const tail=[first.slice(q[0].length),...lines.slice(i+1)].join('\n'), end=tail.indexOf(q[1]);
      if(end<0||!blank(tail.slice(end+3).split('\n',1)[0]))return null;
      row=paragraph(tail.slice(0,end));
    }else if(row.startsWith('#'))row=commentParagraph(/^#/);
    else return null;
  }else if(lang==='Markdown'&&/^#{1,6} /.test(row))row=row.replace(/^#{1,6} +/,'');
  else if(row.startsWith('/*')&&(slashLang.has(lang)||lang==='CSS')){
    const block=lines.join('\n').slice(2),end=block.indexOf('*/');
    if(end<0)return null;
    row=paragraph(block.slice(0,end).split('\n').map(line=>line.replace(/^[ \t*]+/,'')).join('\n').replace(/^[ \t\n]+|[ \t\n]+$/g,'').replace(/^!+/,''));
  }else if(row.startsWith('//')&&slashLang.has(lang))row=commentParagraph(/^\/\/[!/]?/);
  else if(row.startsWith('#')&&hashLang.has(lang))row=commentParagraph(/^#/);
  else if(row.startsWith('--')&&dashLang.has(lang))row=commentParagraph(/^--/);
  else return null;
  row=row.replace(/\x60([A-Za-z][A-Za-z0-9_-]{0,30})\x60/g,'$1').replace(/[ \t]+/g,' ').replace(/^ | $/g,'');
  if([...row].length<4||[...row].length>240||!(/^\p{L}[\p{L}\p{Nd} _.,!?()'’–—-]*$/u.test(row)))return null;
  if(/copyright|licen[sc]e|SPDX|all rights reserved|generated|@|credential|passwd|password|passphrase|secret|private|confidential|bearer|token|api[-_ ]?key|access[-_ ]?key|(?:access|activation|verification|recovery|security|device|unlock)[-_ ]?code|client[-_ ]?(?:id|identifier)|internal use|todo|fixme|gh[pousr]_|github_pat_|sk-[A-Za-z0-9]{16}|AKIA[A-Z0-9]{12}|ASIA[A-Z0-9]{12}|[a-z0-9_-]{25,}|[0-9]{4,}|\.[a-z]{2,}(?![a-z])/i.test(row))return null;
  const sentence=row.split(/(?<=[.!?]) +/,1)[0];return [...sentence].length<=144&&sentence.includes(' ')?sentence:null;
}

function explicitExports(clean,masks,lang){
  const result=[];
  function add(name){if(name.length<=80&&!result.includes(name)&&result.length<16)result.push(name)}
  const allUses=lang==='Python'?masks.filter(s=>/\b__all__\b/.test(s)):[];
  // CommonJS aliases can be shadowed, rebound or replaced. Claim names
  // only when all references to the corresponding binding are simple
  // property assignments. ES module declarations are independent.
  const cjs=lang==='JavaScript'||lang==='TypeScript';
  const refs=cjs?masks.map(line=>line.replace(/\bmodule\s*\.\s*exports\s*\.\s*[A-Za-z_]\w*\s*=(?!=|>)/g,'').replace(/\bexports\s*\.\s*[A-Za-z_]\w*\s*=(?!=|>)/g,'')):[];
  const moduleSafe=!refs.some(line=>/\bmodule\b/.test(line));
  const exportsSafe=moduleSafe&&!refs.some(line=>/\bexports\b/.test(line));
  const depth=[];
  for(let i=0;i<masks.length;i++){
    const bare=masks[i];
    if(['JavaScript','TypeScript','Rust','Go'].includes(lang)){
      const top=!depth.length;
      for(const ch of bare){
        if('({['.includes(ch))depth.push(ch);
        else if(')}]'.includes(ch)&&(!depth.length||'({['[')}]'.indexOf(ch)]!==depth.pop()))return result;
      }
      if(!top)continue;
    }
    if(lang==='JavaScript'||lang==='TypeScript'){
      let m=/^[ \t]*export[ \t]+(?:declare[ \t]+)?(?:async[ \t]+)?(?:const|let|var|function|class|interface|enum|type)[ \t]+([A-Za-z_]\w*)(?=[ \t({:;=<\[]|$)/.exec(bare);
      if(m)add(m[1]);
      else if(/^[ \t]*export[ \t]+default\b/.test(bare))add('default');
      else{
        const names=/^[ \t]*export[ \t]*(?:type[ \t]+)?\{([^}]{1,512})\}/.exec(bare);
        if(names){for(const part of names[1].split(',')){
          m=/^[ \t]*(?:type[ \t]+)?([A-Za-z_]\w*)(?:[ \t]+as[ \t]+([A-Za-z_]\w*))?[ \t]*$/.exec(part);if(m)add(m[2]||m[1]);
        }}else{m=/^[ \t]*(module\.)?exports\.([A-Za-z_]\w*)[ \t]*=(?!=|>)/.exec(bare);if(m&&(m[1]?moduleSafe:exportsSafe))add(m[2])}
      }
    }else if(lang==='Python'&&allUses.length===1&&/^__all__[ \t]*=/.test(bare)){
      const m=/^__all__[ \t]*=[ \t]*(?:\[([^\[\]]{0,512})\]|\(([^()]{0,512})\))[ \t]*$/.exec(clean[i]);
      if(m&&(m[1]!==undefined||m[2].includes(','))){const parts=(m[1]??m[2]).replace(/^[ \t]+|[ \t]+$/g,'').replace(/,$/,'').split(',');
        const names=parts.map(s=>/^[ \t]*(["'])([A-Za-z_]\w*)\1[ \t]*$/.exec(s));if(names.every(Boolean))for(const n of names)add(n[2]);}
    }else if(lang==='Python'&&!allUses.length){
      const m=/^from[ \t]+[.\w]+[ \t]+import[ \t]+([A-Za-z_]\w*)[ \t]+as[ \t]+\1[ \t]*$/.exec(bare);if(m)add(m[1]);
    }else if(lang==='Rust'){
      const m=/^pub[ \t]+(?:async[ \t]+)?(?:fn|struct|enum|trait|mod|type|const|static)[ \t]+([A-Za-z_]\w*)(?=[ \t({:;=<\[]|$)/.exec(bare);if(m)add(m[1]);
    }else if(lang==='Go'){
      const m=/^(?:func|type|const|var)[ \t]+([A-Z]\w*)(?=[ \t({:;=<\[]|$)/.exec(bare);if(m)add(m[1]);
    }
    if(result.length===16)break;
  }return result;
}

const directory=p=>p.slice(0,p.lastIndexOf('/')<0?0:p.lastIndexOf('/'));
function join(...parts){
  let joined=''; for(const p of parts){if(p.startsWith('/'))joined=p;else joined+=(joined&&!joined.endsWith('/')?'/':'')+p}
  const abs=joined.startsWith('/'), out=[];
  for(const p of joined.split('/')){if(!p||p==='.')continue;if(p==='..'){if(out.length&&out[out.length-1]!=='..')out.pop();else if(!abs)out.push(p)}else out.push(p)}
  return (abs?'/':'')+out.join('/')||'.';
}
const jsExt=['.js','.jsx','.ts','.tsx','.mjs','.cjs','.mts','.cts','.json'];
const namespaceLang=new Set(['Java','C#','PHP']);
// The sampler can resolve literal paths against the verified tree before another
// file is fetched. Final graph edges are always resolved against mapped files.
// Character offsets refer to masked source: literals and comments cannot define
// variables, parentheses or blocks. Unclosed blocks end at the sampled prefix.
function bindings(code,names,js,factories=new Set()){
  const pairs=new Map(),braces=[],parents=new Map(),parens=[],stack=[],blocks=[];
  const open='([{',close=')]}',ranges=new Map(),functions=[];
  for(const m of code.matchAll(/[()[\]{}]/g)){
    const c=m[0],i=m.index;
    if(open.includes(c)){stack.push([c,i]);if(c==='(')parens.push(i);
      if(c==='{'){parents.set(i,blocks.at(-1)??-1);blocks.push(i);braces.push(i)}}
    else if(stack.at(-1)?.[0]===open[close.indexOf(c)]){
      const [,start]=stack.pop();pairs.set(start,i);if(c==='}')blocks.pop();
    }
  }
  const end=i=>i<0?code.length:pairs.get(i)??code.length;
  function blockAt(pos){
    let lo=0,hi=braces.length;while(lo<hi){const m=(lo+hi)>>1;if(braces[m]<pos)lo=m+1;else hi=m}
    let b=braces[lo-1]??-1;while(b>=0&&end(b)<pos)b=parents.get(b);return b;
  }
  function add(n,a,b){if(!names.has(n))return;if(!ranges.has(n))ranges.set(n,[]);ranges.get(n).push([a,b])}
  function next(i){while(i<code.length&&/\s/.test(code[i]))i++;return i}
  function expr(i,jsExpr=false){
    for(;i<code.length;i++){
      const c=code[i];if(open.includes(c)){i=end(i);continue}
      if(close.includes(c)||c===';'||c==='\n'||jsExpr&&c===',')break;
    }return i;
  }
  function arrow(n,i){i=next(i);add(n,i,code[i]==='{'?end(i):expr(i,true))}
  // Parameter lists can contain nested struct types or default expressions.
  for(const a of parens){
    const z=pairs.get(a);if(z===undefined)continue;
    const lead=code.slice(Math.max(0,a-180),a),prev=/([A-Za-z_$][\w$]*)\s*$/.exec(lead)?.[1];
    let b=next(z+1),isArrow=js&&code.startsWith('=>',b);
    if(js){
      if(['if','while','switch','for','with'].includes(prev)||!isArrow&&code[b]!=='{')continue;
    }else{
      if(!/\bfunc\s*(?:[A-Za-z_]\w*\s*)?$/.test(lead)&&!/\)\s*[A-Za-z_]\w*\s*$/.test(lead))continue;
      if(code[b]!=='{'){const at=code.indexOf('{',b);if(at<0||at-b>1000||/[;=]/.test(code.slice(b,at)))continue;b=at}
    }
    if(!isArrow)functions.push([b,end(b)]);
    const parts=code.slice(a+1,z).split(',');
    for(const part of parts){
      const m=/^\s*(?:\.\.\.)?([A-Za-z_$][\w$]*)(?=\s|[:,=]|$)/.exec(part);
      if(m){if(isArrow)arrow(m[1],b+2);else add(m[1],b,end(b))}
      if(js&&/^\s*\{/.test(part)){
        for(const name of names)if(new RegExp('(?:^|[,{])\\s*'+name+'\\s*(?=[,}=]|$)').test(part))
          {if(isArrow)arrow(name,b+2);else add(name,b,end(b))}
      }
    }
  }
  if(js){
    for(const m of code.matchAll(/\b(require)\s*=>/g))arrow(m[1],m.index+m[0].length);
    for(const m of code.matchAll(/\b(const|let|var|class|function)\s+(require)\b/g)){
      let b=blockAt(m.index);
      if(m[1]==='const'&&b<0){
        const init=/^\s*=\s*([A-Za-z_$][\w$]*)\s*\(\s*import\s*\.\s*meta\s*\.\s*url\s*\)\s*(?:;|$)/.exec(code.slice(m.index+m[0].length));
        if(init&&factories.has(init[1]))continue;
      }
      if(m[1]==='var'){b=-1;for(const [a,z] of functions)if(a<m.index&&z>m.index&&a>b)b=a}
      add(m[2],b,end(b));
    }
  }else{
    for(const m of code.matchAll(/:=|\bvar\s+([A-Za-z_]\w*)/g)){
      const lhs=m[1]?[m[1]]:[];let j=m.index-1;
      if(!lhs.length)while(j>=0){
        while(j>=0&&/\s/.test(code[j]))j--;const z=j+1;while(j>=0&&/\w/.test(code[j]))j--;
        if(j+1===z)break;lhs.push(code.slice(j+1,z));while(j>=0&&/\s/.test(code[j]))j--;
        if(code[j]!==',')break;j--;
      }
      if(!lhs.some(n=>names.has(n)))continue;
      const b=blockAt(m.index),right=m.index+m[0].length;
      let start=expr(right),until=end(b);
      const stmt=code.slice(Math.max(code.lastIndexOf(';',m.index-1),code.lastIndexOf('\n',m.index-1),b)+1,m.index);
      if(/\b(?:if|for|switch)\b/.test(stmt)){
        // The body of a short control statement is a narrower scope than
        // its enclosing function. The header's binding is not file-wide.
        const body=code.indexOf('{',code[start]===';'?start:right);
        if(body>=0&&body<until){until=end(body);if(start>body)start=body}
      }
      for(const n of lhs)add(n,start,until);
    }
  }
  return (n,i)=>ranges.get(n)?.some(([a,b])=>a<=i&&i<=b)??false;
}

const jsCache=new WeakMap();
function literalJS(facts){
  if(jsCache.has(facts))return jsCache.get(facts);
  const code=facts.clean.join('\n'),mask=facts.mask.join('\n'),found=[];
  const factories=new Set();
  for(const m of code.matchAll(/(?:^|\n)\s*(import)\s*\{([^}]*)\}\s*from\s*(["'])(?:node:)?module\3/g)){
    if(!mask.slice(m.index,m.index+m[0].indexOf('{')).includes('import'))continue;
    for(const item of m[2].split(',')){
      const f=/^\s*createRequire(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*$/.exec(item);
      if(f)factories.add(f[1]??'createRequire');
    }
  }
  const shadows=/\brequire\b/.test(mask)?bindings(mask,new Set(['require']),true,factories):()=>false;
  const pattern=ascii(/\b(from|import|require)\s*(\(\s*)?(["'])([^"'\r\n\\]+)\3/g);
  for(const m of code.matchAll(pattern)){
    if(!mask[m.index]?.trim()||m[1]==='require'&&shadows('require',m.index))continue;
    let before=m.index-1;while(before>=0&&/\s/.test(mask[before]))before--;
    if(before>=0&&'.#$'.includes(mask[before]))continue;
    if(m[1]==='require'&&!m[2]||m[1]==='from'&&m[2])continue;
    if(m[2]){
      // A static first argument must end here, not continue as a concatenation.
      let j=m.index+m[0].length;while(j<code.length&&/\s/.test(code[j]))j++;
      if(mask[j]!==')'&&!(m[1]==='import'&&mask[j]===','))continue;
    }
    found.push([m[4],m[1]==='require'?'require':'import']);
  }
  jsCache.set(facts,found);return found;
}
// A package qualifier is an identifier, not a field in an expression like
// obj.util.Value. Inspect masked source across line breaks after a dot.
function* goSelectors(code){
  for(const m of code.matchAll(/\b([A-Za-z_]\w*)\s*\.\s*([A-Z]\w*)/g)){
    let before=m.index-1;while(before>=0&&/\s/.test(code[before]))before--;
    if(before<0||code[before]!=='.')yield m;
  }
}
function resolvedImports(p,lang,facts,paths,dirs,packages,roots,goDefs=null,nominate=null,goPlanHints=false){
  const d=directory(p),hits=new Set();
  if(lang==='JavaScript'||lang==='TypeScript'){
    for(const [ref,kind] of literalJS(facts)){
      const q=roots.jsFile(p,ref,kind,nominate);if(q&&paths.has(q))hits.add(q);
    }return hits;
  }
  const choose=cs=>{for(const c of cs)if(paths.has(c)){hits.add(c);return true}return false};
  const py=(base,module)=>{const t=module?join(base,module.split('.').join('/')):base||'.';return choose([t+'.py',t+'.pyi',join(t,'__init__.py'),join(t,'__init__.pyi')])};
  const seenGoDirs=new Set(),goAliases=new Map(),selectors=new Map();let goBlock=false;
  if(lang==='Go'&&nominate)for(const m of goSelectors(facts.mask.join('\n'))){
    if(!selectors.has(m[1]))selectors.set(m[1],new Set());selectors.get(m[1]).add(m[2].toLowerCase());
  }
  for(let i=0;i<facts.clean.length;i++){
    const line=facts.clean[i],bare=facts.mask[i];
    function* codeMatches(pattern){for(const m of line.matchAll(ascii(pattern)))if(strip(bare[m.index]||''))yield m}
    if(lang==='Python'){
      const m=ascii(/^\s*from\s+([.\w]+)\s+import\s+(.+)/).exec(line);
      if(m){const level=/^\.*/.exec(m[1])[0].length,base=level?join(d,...Array(Math.min(1025,Math.max(0,level-1))).fill('..')):'',mod=m[1].slice(level);
        for(const part of m[2].replace(/^[() ]+|[() ]+$/g,'').split(',')){const v=/^[A-Za-z_]\w*/.exec(strip(part));const sub=(mod?mod+'.':'')+(v?v[0]:'');if(!v||(!py(base,sub)&&!(!level&&py('src',sub)))){if(!py(base,mod)&&!level)py('src',mod)}}
      }else{const m=plainPyImport.exec(line);if(m)for(const part of m[1].split(',')){const v=/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/.exec(strip(part));if(v&&!py('',v[0]))py('src',v[0])}}
    }else if(lang==='Go'){
      if(/^\s*import\s*\(/.test(bare))goBlock=true;
      if(goBlock||/^\s*import(?:\s|$)/.test(bare))for(const m of line.matchAll(/["`]([^"`]+)["`]/g)){
        const dir=roots.goDir(p,m[1],nominate,goPlanHints&&!goDefs&&Boolean(nominate));if(dir===null)continue;
        const prefix=line.slice(0,m.index).trim().replace(/^import(?:\s*\()?\s*/,'').trim();
        if(goDefs){
          const decl=goDefs.get(dir);if(!decl||decl.names.size!==1||decl.names.has('main'))continue;
          for(const q of decl.initializers)if(q!==p)hits.add(q);
          if(decl.sole&&decl.sole!==p)hits.add(decl.sole);
          const alias=prefix||[...decl.names][0];if(alias!=='_'&&/^[A-Za-z_]\w*$/.test(alias))goAliases.set(alias,decl.symbols);
        }else if(!seenGoDirs.has(dir)){
          // Candidate reads only. The final graph needs a declaration,
          // a package initializer or a unique unconditional package file.
          seenGoDirs.add(dir);
          let files=(dirs.get(dir)||[]).filter(q=>q.endsWith('.go')&&!q.endsWith('_test.go')&&q!==p);
          if(nominate&&files.length>3){
            const refs=selectors.get(prefix||m[1].split('/').at(-1))||[];
            const score=q=>{const stem=q.slice(q.lastIndexOf('/')+1,-3).toLowerCase().replaceAll('_','');
              let s=/^(?:types|interface|constants|features|register|config)$/.test(stem)?2:0;
              if(stem==='doc'||stem.includes('generated')||stem.endsWith('.pb'))return -2;
              for(const sym of refs)if(stem.length>=3&&sym.length>=3&&(sym.startsWith(stem)||stem.startsWith(sym)))s=5;
              return s;
            };
            files=files.map(q=>[q,score(q)]).sort((a,b)=>b[1]-a[1]||compare(a[0],b[0])).slice(0,3).map(r=>r[0]);
          }
          for(const q of files)hits.add(q);
        }
      }if(goBlock&&bare.includes(')'))goBlock=false;
    }else if(lang==='Rust'){
      const stem=p.slice(p.lastIndexOf('/')+1).slice(0,-3),parent=['main','lib','mod'].includes(stem)?d:join(d,stem);
      const m=/\bmod\s+([A-Za-z_]\w*)\s*;/.exec(bare);if(m){const base=join(parent,m[1]);choose([base+'.rs',join(base,'mod.rs')])}
      const u=ascii(/\buse\s+(crate|self|super)::([A-Za-z_]\w*(?:::[A-Za-z_]\w*)*)/).exec(bare);
      if(u){const parents=p.split('/').slice(0,-1);const base=u[1]==='crate'?parents.slice(0,parents.lastIndexOf('src')+1).join('/'):u[1]==='super'?directory(parent):parent;
        const pieces=u[2].split('::',513);while(pieces.length){const t=join(base,...pieces);if(choose([t+'.rs',join(t,'mod.rs')]))break;pieces.pop()}}
    }else if(namespaceLang.has(lang)){
      const pattern={'Java':/\bimport\s+(?:static\s+)?([\w.*]+)\s*;/g,'C#':/\busing\s+(?:static\s+)?(?:\w+\s*=\s*)?([\w.]+)\s*;/g,'PHP':/\buse\s+([\w\\]+)(?:\s+as\s+\w+)?\s*;/g}[lang];
      for(const m of codeMatches(pattern)){
        const name=m[1].replace(/[.*]+$/,'').replace(/^\\+|\\+$/g,'');let found=packages.get(lang+':'+name);
        if(!found&&lang==='Java'&&m[0].includes('static '))found=packages.get(lang+':'+name.split('.').slice(0,-1).join('.'));
        for(const target of found||[])if(target!==p)hits.add(target);
      }
      if(lang==='PHP')for(const m of codeMatches(/\b(?:require|include)(?:_once)?\s*\(?\s*(?:(__DIR__)\s*\.\s*)?["']([^"']+)["']/g)){
        const ref=m[1]?m[2].replace(/^\/+/,''):m[2];choose([join(d,ref),ref]);
      }
    }else if(lang==='Ruby'){
      for(const m of codeMatches(/\brequire(_relative)?\s*\(?\s*["']([^"']+)["']/g))
        choose((m[1]?[d]:['lib','']).flatMap(root=>[join(root,m[2]),join(root,m[2])+'.rb']));
    }else if(lang==='C'||lang==='C++'){
      const m=/^\s*#\s*include\s*"([^"]+)"/.exec(line);if(m)choose([join(d,m[1]),m[1],join('include',m[1])]);
      else {
        // Only explicit project namespaces under the conventional include
        // root, never a guess from a system header's basename.
        const named=/^\s*#\s*include\s*<([A-Za-z_][\w.-]*(?:\/[\w.-]+)+)>/.exec(line);
        if(named&&!named[1].split('/').some(s=>s==='.'||s==='..'))choose(['include/'+named[1]]);
      }
    }
  }
  if(goAliases.size){
    const code=facts.mask.join('\n'),shadows=bindings(code,new Set(goAliases.keys()),false);
    for(const m of goSelectors(code)){
      const defs=goAliases.get(m[1])?.get(m[2]);
      if(defs?.size===1&&!shadows(m[1],m.index))for(const q of defs)if(q!==p)hits.add(q);
    }
  }
  return hits;
}
const depth=line=>(line.match(/[({\[]/g)||[]).length-(line.match(/[)}\]]/g)||[]).length;
function importResolver(rows,source,knownPaths=null){
  const paths=new Set(rows.map(r=>r.path)),dirs=new Map(),packages=new Map(),roots=new ImportRoots(knownPaths??paths),goDefs=new Map();
  const goFiles=new Map();
  for(const p of roots.tree)if(p.endsWith('.go')&&!p.endsWith('_test.go')){const d=directory(p);goFiles.set(d,(goFiles.get(d)||0)+1)}
  const append=(map,key,val)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(val)};
  for(const r of rows){
    const p=r.path,d=directory(p),lang=r.language;append(dirs,d,p);
    roots.observe(p,source.get(p).clean);
    if(lang==='Go'&&!p.endsWith('_test.go')){
      // Build-tagged command files often generate code beside the library.
      // Their declarations are not part of the importable package.
      if(source.get(p).constrained&&source.get(p).mask.some(line=>/^package\s+main\b/.test(line)))continue;
      if(!goDefs.has(d))goDefs.set(d,{names:new Set(),symbols:new Map(),initializers:new Set(),sole:null});
      const index=goDefs.get(d);
      const unconditional=!source.get(p).constrained&&!/_(?:aix|android|darwin|dragonfly|freebsd|illumos|ios|js|linux|netbsd|openbsd|plan9|solaris|wasip1|windows|386|amd64|arm(?:64)?|loong64|mips\w*|ppc\w*|riscv\w*|s390x|sparc\w*|wasm)\.go$/.test(p);
      if(unconditional&&goFiles.get(d)===1)index.sole=p;
      let group=false,nesting=0;for(const line of source.get(p).mask){
        if(unconditional&&/^func\s+init\s*\(\s*\)/.test(line))index.initializers.add(p);
        if(group&&nesting>0){nesting+=depth(line);continue}
        let m=/^package\s+(\w+)/.exec(line);if(m)index.names.add(m[1]);
        if(/^(?:const|var|type)\s*\(\s*$/.test(line)){group=true;continue}
        if(group&&/^\s*\)/.test(line)){group=false;continue}
        // In grouped declarations skip nested expressions and type bodies; a
        // field of a struct inside a type block is not a package export.
        if(group)nesting+=depth(line);
        m=group?/^\s+([A-Z]\w*)\b/.exec(line):/^(?:type|func|var|const)\s+([A-Z]\w*)\b/.exec(line);if(!m)continue;
        if(!index.symbols.has(m[1]))index.symbols.set(m[1],new Set());index.symbols.get(m[1]).add(p);
      }
    }
    if(namespaceLang.has(lang)){
      let ns='';const sep=lang==='PHP'?'\\':'.',marker=lang==='Java'?'package':'namespace';
      for(const line of source.get(p).mask){const m=ascii(new RegExp('\\b'+marker+'\\s+([\\w.\\\\]+)')).exec(line);if(m){ns=m[1];while(ns.startsWith(sep))ns=ns.slice(1);while(ns.endsWith(sep))ns=ns.slice(0,-1);break}}
      for(const s of r.symbols)if(['class','interface','enum','struct','trait'].includes(s.kind)){
        append(packages,lang+':'+ns,p);append(packages,lang+':'+(ns?ns+sep:'')+s.name,p);
      }
    }
  }
  return row=>resolvedImports(row.path,row.language,source.get(row.path),paths,dirs,packages,roots,goDefs);
}
function edges(rows,source,knownPaths=null){
  const imports=importResolver(rows,source,knownPaths);
  let budget=2_000_000,limited=false;const utf8=new TextEncoder(),widths=new Map(rows.map(r=>[r.path,utf8.encode(r.path).length]));
  for(const row of rows){
    const p=row.path,hits=imports(row);
    for(const q of [...hits].sort(compare)){
      const cost=widths.get(p)+widths.get(q)+32;
      if(row.imports.length>=64||cost>budget){limited=true;continue}
      row.imports.push(q);budget-=cost;
    }
  }return limited;
}

export { strip, wordset, directory, resolvedImports, lex, edges, symbols, headerSummary, explicitExports };

// The offline survey builder applies the same lexical checks as live reads.
export { literalJS, goSelectors, bindings, importResolver };
