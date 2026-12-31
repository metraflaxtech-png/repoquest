// Static resolution only: no package scripts, compiler plugins or remote configs.
export const dirname=p=>p.slice(0,Math.max(0,p.lastIndexOf('/')));
export function local(...parts){
  const out=[];
  for(const part of parts){
    if(typeof part!=='string'||/^(?:\/|[a-z]+:)|[\\\0]/i.test(part))return null;
    for(const s of part.split('/')){
      if(!s||s==='.')continue;
      if(s==='..'){if(!out.length)return null;out.pop()}else out.push(s);
    }
  }
  return out.join('/');
}
const object=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const own=(o,k)=>Object.hasOwn(o,k);
const ext=['.js','.jsx','.ts','.tsx','.mjs','.cjs','.mts','.cts','.json'];
function file(tree,base){
  if(base===null)return null;
  if(tree.has(base))return base;
  const suffix=/\.(mjs|cjs|jsx?|tsx?)$/.exec(base);
  if(suffix){
    const alternatives={js:['.ts','.tsx'],jsx:['.tsx'],mjs:['.mts'],cjs:['.cts']};
    for(const e of alternatives[suffix[1]]||[]){const p=base.slice(0,-suffix[0].length)+e;if(tree.has(p))return p}
  }
  for(const stem of [base,base?base+'/index':'index'])for(const e of ext)if(tree.has(stem+e))return stem+e;
  return null;
}
function nearest(tree,d,names){
  while(true){for(const name of names){const p=d?d+'/'+name:name;if(tree.has(p))return p}
    if(!d)return null;d=dirname(d)}
}
const manifest=p=>/(?:^|\/)(?:package\.json|[tj]sconfig(?:[.-][\w.-]+)?\.json|go\.mod|go\.work|pnpm-workspace\.yaml)$/.test(p);

// Runtime sources use their own require function. A lib directory alone
// cannot turn an npm dependency into a local import. Require the actual
// bootstrap declarations and the registry binding in the same source file.
export const builtinSyntax="internalBinding('builtins');\nclass BuiltinModule {}\nfunction requireBuiltin(id) {}";
export function builtinRoot(path,lines){
  if(!/(?:^|\/)lib\/internal\/bootstrap\/[^/]+\.js$/.test(path))return null;
  return lines.some(s=>/^(?:(?:const\s+\{[\w,\s]*)?}\s*=\s*)?internalBinding\((['"])builtins\1\);$/.test(s))&&
    lines.some(s=>/^class BuiltinModule\s*\{/.test(s))&&
    lines.some(s=>/^function requireBuiltin\(\w+\)\s*\{/.test(s))
    ?dirname(dirname(dirname(path))):null;
}

function json(lines){
  // lex() already removed comments without altering quoted strings. Strip only
  // trailing commas outside strings (JSONC), not commas inside an alias name.
  try {const v=JSON.parse(lines.join('\n').replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g,s=>s===','?'':s));return object(v)?v:null}
  catch{return null}
}
function stars(s,k){
  if(typeof k!=='string'||k.length>1024)return null;
  const i=k.indexOf('*');if(i<0)return s===k?'':null;
  if(k.indexOf('*',i+1)>=0||s.length<k.length-1||!s.startsWith(k.slice(0,i))||!s.endsWith(k.slice(i+1)))return null;
  return s.slice(i,s.length-(k.length-i-1));
}
function mapping(map,s){
  if(!object(map))return null;
  if(own(map,s))return [map[s],''];
  let best=null,len=-1,post=-1;
  for(const k of Object.keys(map)){
    const n=k.indexOf('*'),v=stars(s,k);if(v!==null&&(n>len||n===len&&k.length>post)){best=[map[k],v];len=n;post=k.length}
  }
  return best;
}
function workspaceMatch(path,globs){
  if(!Array.isArray(globs)||globs.length>256)return false;
  // Segment matching avoids regex backtracking on untrusted workspace globs.
  const parts=path.split('/');let result=false;
  for(let g of globs){
    if(typeof g!=='string'||g.length>512)continue;
    const neg=g.startsWith('!');g=g.slice(Number(neg)).replace(/^\.\//,'').replace(/\/$/,'');
    const pattern=g.split('/');let states=new Set([0]);
    for(const segment of pattern){const next=new Set();
      for(const i of states){if(segment==='**'){for(let n=i;n<=parts.length;n++)next.add(n)}
        else if(i<parts.length&&stars(parts[i],segment)!==null)next.add(i+1)}
      states=next;
    }
    if(states.has(parts.length))result=!neg;
  }
  return result;
}
function pnpm(lines){
  const out=[];let inside=false;
  for(const l of lines){
    if(/^packages:\s*$/.test(l)){inside=true;continue}
    if(inside){const m=/^\s+-\s+(?:'([^']+)'|"([^"]+)"|([^\s#]+))\s*$/.exec(l);if(m)out.push(m[1]??m[2]??m[3]);else if(/^\S/.test(l))break}
  }return out;
}
function goManifest(lines,work){
  const data={module:null,replace:new Map(),require:new Map(),use:[]};let block='';
  for(let line of lines){
    line=line.replace(/\s*\/\/.*$/,'').trim();
    if(line===')'){block='';continue}
    const header=/^(module|require|replace|use)\s*\($/.exec(line);if(header){block=header[1];continue}
    const m=/^(module|require|replace|use)\s+(.+)$/.exec(line), key=m?.[1]??block, rhs=m?.[2]??line;
    if(key==='module'&&!work){const x=/^"?([^"\s]+)"?$/.exec(rhs);if(x)data.module=x[1]}
    if(key==='require'&&!work){const x=/^([^\s]+)\s+(v\d+\.\d+\.\d+(?:[-+][\w.+-]+)?)$/.exec(rhs);if(x)data.require.set(x[1],x[2])}
    if(key==='replace'){const x=/^(\S+)(?:\s+(v\S+))?\s+=>\s+(.+)$/.exec(rhs);
      if(x){const dest=/^"?(\.{1,2}(?:\/[^"\s]+)?)"?$/.exec(x[3]);data.replace.set(x[1]+(x[2]?' '+x[2]:''),dest?.[1]??null)}}
    if(key==='use'&&work){const x=/^"?(\.{1,2}(?:\/[^"\s]+)?)"?$/.exec(rhs);if(x)data.use.push(x[1])}
  }return data;
}
const pkgName=s=>/^(?:@[\w.-]+\/)?[\w.-]+(?=\/|$)/.exec(s)?.[0];
export class ImportRoots{
  constructor(tree){this.tree=tree;this.js=new Map();this.go=new Map();this.workspaces=new Map();this.names=new Map();this.configCache=new Map();this.wsCache=new Map();
    this.builtins=new Set();
    this.byLeaf=new Map();for(const p of tree)if(p.endsWith('/package.json')){const d=dirname(p),leaf=d.split('/').at(-1);
      if(!this.byLeaf.has(leaf))this.byLeaf.set(leaf,[]);this.byLeaf.get(leaf).push(p)}
  }
  observe(p,lines){
    const root=builtinRoot(p,lines);
    if(root){this.builtins.add(root);return true}
    if(!manifest(p)||this.js.has(p)||this.go.has(p)||this.workspaces.has(p))return false;
    const d=dirname(p);
    if(p.endsWith('go.mod')||p.endsWith('go.work'))this.go.set(p,goManifest(lines,p.endsWith('go.work')));
    else if(p.endsWith('pnpm-workspace.yaml'))this.workspaces.set(p,pnpm(lines));
    else {
      const data=json(lines);this.js.set(p,data);
      if(p.endsWith('package.json')&&data){if(typeof data.name==='string'){
        if(!this.names.has(data.name))this.names.set(data.name,[]);this.names.get(data.name).push(d)}
        const ws=data.workspaces;if(ws)this.workspaces.set(p,Array.isArray(ws)?ws:ws.packages)}
    }
    this.configCache.clear();this.wsCache.clear();return true;
  }
  sameWorkspace(p,target){
    if(nearest(this.tree,dirname(p),['package.json'])===local(target,'package.json'))return true;
    const k=dirname(p)+'\0'+target;if(this.wsCache.has(k))return this.wsCache.get(k);
    let ok=false;for(const [f,patterns] of this.workspaces){const d=dirname(f),prefix=d?d+'/':'';
      if(p.startsWith(prefix)&&target.startsWith(prefix)&&workspaceMatch(target.slice(prefix.length),patterns)){ok=true;break}}
    this.wsCache.set(k,ok);return ok;
  }
  config(start){
    if(this.configCache.has(start))return this.configCache.get(start);
    let p=start,stack=[],seen=new Set();
    while(p&&stack.length<12&&!seen.has(p)){
      seen.add(p);const cfg=this.js.get(p);if(!cfg)break;
      stack.unshift([dirname(p),cfg]);const e=cfg.extends;
      p=typeof e==='string'&&/^\.{1,2}\//.test(e)?local(dirname(p),e):null;
      if(p&&!p.endsWith('.json'))p+='.json';
    }
    let base=null,hasBase=false,aliases=null,anchor=null;
    for(const [d,c] of stack){const o=c.compilerOptions;if(!object(o))continue;
      if(typeof o.baseUrl==='string'){hasBase=true;base=local(d,o.baseUrl)}
      if(object(o.paths)){aliases=o.paths;anchor=d}}
    const value={base,aliases,anchor:hasBase?base:anchor};this.configCache.set(start,value);return value;
  }
  jsFile(p,s,kind,nominate){
    if(s==='.'||s==='..'||/^\.{1,2}\//.test(s))return file(this.tree,local(dirname(p),s));
    if(!/^(?:[\w@#~.-]+)(?:\/[\w@#~.+-]+)*$/.test(s)||s.split('/').some(v=>v==='.'||v==='..'))return null;
    const d=dirname(p), cfg=nearest(this.tree,d,['tsconfig.json','jsconfig.json']);
    if(this.builtins.size&&kind==='require'&&p.endsWith('.js')){
      let root=d;while(root&&!this.builtins.has(root))root=dirname(root);
      const scope=nearest(this.tree,d,['package.json']);
      if(root&&!scope?.startsWith(root+'/')&&!p.startsWith(root+'/internal/deps/')){
        const target=root+'/'+s+'.js';
        if(!this.tree.has(target)||target.startsWith(root+'/internal/deps/'))return null;
        return nearest(this.tree,dirname(target),['package.json'])===scope?target:null;
      }
    }
    if(cfg){
      if(!this.js.has(cfg)&&/[\/#~]/.test(s))nominate?.(cfg);
      const e=this.js.get(cfg)?.extends;if(typeof e==='string'&&/^\.{1,2}\//.test(e)){
        let next=local(dirname(cfg),e);if(next&&!next.endsWith('.json'))next+='.json';if(this.tree.has(next)&&!this.js.has(next))nominate?.(next)}
      const {base,aliases,anchor}=this.config(cfg),a=mapping(aliases,s);
      if(a&&anchor!==null&&Array.isArray(a[0]))for(const t of a[0]){
        if(typeof t==='string'){const r=file(this.tree,local(anchor,t.replace('*',()=>a[1])));if(r)return r}}
      if(base!==null){const r=file(this.tree,local(base,s));if(r)return r}
    }
    const name=pkgName(s);if(!name)return null;
    if(nominate){for(const f of this.byLeaf.get(name.split('/').at(-1))||[])if(!this.js.has(f))nominate(f);
      if(this.byLeaf.has(name.split('/').at(-1)))for(const f of ['package.json','pnpm-workspace.yaml'])if(this.tree.has(f)&&!this.js.has(f)&&!this.workspaces.has(f))nominate(f)}
    const dirs=(this.names.get(name)||[]).filter(x=>this.sameWorkspace(p,x));if(dirs.length!==1)return null;
    const dir=dirs[0],pkg=this.js.get(local(dir,'package.json')),sub=s.slice(name.length+1);
    if(own(pkg,'exports')){
      let value=pkg.exports,wild='';if(object(value)&&Object.keys(value).some(k=>k.startsWith('.'))){
        const m=mapping(value,sub?'./'+sub:'.');if(!m)return null;[value,wild]=m;
      }else if(sub)return null;
      // Follow the source statement's import/require and default branches.
      // Unspecified runtime conditions with different destinations are ambiguous.
      for(let depth=0;depth<8&&object(value);depth++){
        let v;for(const [k,t] of Object.entries(value)){if(k==='types'||k===(kind==='require'?'import':'require'))continue;
          if(k!=='default'&&k!==kind)return null;v=t;break}value=v}
      if(typeof value!=='string'||!value.startsWith('./')||value.split('/').includes('..'))return null;
      const target=local(dir,value.replaceAll('*',()=>wild));
      if(this.tree.has(target))return target;
      // Export targets are exact URLs. A TS importer may substitute its
      // source extension for an explicit .js/.mjs/.cjs build target only.
      if(/\.[cm]?tsx?$/.test(p)&&target){
        const m=/\.(js|jsx|mjs|cjs)$/.exec(target);
        if(m)for(const x of {js:['ts','tsx'],jsx:['tsx'],mjs:['mts'],cjs:['cts']}[m[1]]){
          const f=target.slice(0,-m[1].length)+x;if(this.tree.has(f))return f;
        }
      }return null;
    }
    return file(this.tree,local(dir,sub||(typeof pkg.main==='string'?pkg.main:'index')));
  }
  goDir(p,ref,nominate,planHints=false){
    if(!/^[\w.+~-]+(?:\/[\w.+~-]+)*$/.test(ref)||ref.split('/').some(s=>s==='.'||s==='..'))return null;
    const modPath=nearest(this.tree,dirname(p),['go.mod']),mod=this.go.get(modPath);
    if(!mod?.module){if(modPath&&!this.go.has(modPath))nominate?.(modPath);return null}
    const workPath=nearest(this.tree,dirname(p),['go.work']),work=this.go.get(workPath),root=dirname(modPath);
    // Inside the toolchain, module std owns unprefixed standard imports.
    // The adjacent command module may use them too; an arbitrary nested
    // module (even inside src/) does not inherit this lookup root.
    const std=mod.module==='std'&&/(?:^|\/)src$/.test(root)?root:
      mod.module==='cmd'&&/(?:^|\/)src\/cmd$/.test(root)?dirname(root):null;
    if(std&&!ref.split('/')[0].includes('.')&&!/^cmd(?:\/|$)/.test(ref)){
      const manifest=std+'/go.mod';
      if(this.go.get(manifest)?.module!=='std'){
        if(this.tree.has(manifest)&&!this.go.has(manifest))nominate?.(manifest);
        return null;
      }
      if(/^(?:std|C)(?:\/|$)/.test(ref)||ref.split('/').includes('vendor'))return null;
      const path=std+'/'+ref,internal=(path+'/').lastIndexOf('/internal/');
      if(internal>=0&&!p.startsWith(path.slice(0,internal+1)))return null;
      return nearest(this.tree,path,['go.mod'])===manifest?path:null;
    }
    let matches=[];const offer=(key,dir)=>{if(dir!==null&&(ref===key||ref.startsWith(key+'/')))matches.push([key,dir])};
    const declare=(key,d)=>{
      if(d===null||!(ref===key||ref.startsWith(key+'/')))return;
      const f=local(d,'go.mod');
      if(!this.tree.has(f))return;
      if(!this.go.has(f)){
        nominate?.(f);
        // A literal local replacement in the verified parent manifest and
        // a pinned child tree can guide *reads*. It is never evidence of
        // an edge: final resolution still requires the child's declaration.
        if(planHints)offer(key,d);
        return;
      }
      if(this.go.get(f)?.module===key)offer(key,d);
    };
    const inWork=work&&work.use.map(s=>local(dirname(workPath),s)).includes(root);
    if(inWork){
      for(const s of work.use){const d=local(dirname(workPath),s);if(d===null)continue;
        const k=this.go.get(local(d,'go.mod'))?.module;if(k)offer(k,d)}
    }
    let longest=0;
    for(let key=ref;key;key=dirname(key)){
      if(!mod.require.has(key))continue;
      longest=Math.max(longest,key.length);
      const exact=key+' '+mod.require.get(key);
      for(const [r,d] of [...(inWork?[[work.replace,dirname(workPath)]]:[]),[mod.replace,root]]){
        const choice=r.has(exact)?exact:key;if(!r.has(choice))continue;
        const dest=r.get(choice);if(dest!==null)declare(key,local(d,dest));break;
      }
    }
    offer(mod.module,root);
    matches.sort((a,b)=>b[0].length-a[0].length);
    if(!matches.length||matches[0][0].length<longest||matches.some(([key,d])=>key===matches[0][0]&&d!==matches[0][1]))return null;
    const [key,d]=matches[0],path=local(d,ref.slice(key.length).replace(/^\//,''));
    // Don't accidentally resolve a parent module's name inside a nested module.
    const boundary=nearest(this.tree,path,['go.mod']);return boundary&&dirname(boundary)!==d?null:path;
  }
}
