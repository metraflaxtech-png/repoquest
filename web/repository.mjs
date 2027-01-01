import { FAMOUS_REPOS } from '../skills/repoquest/assets/runtime/picks.mjs';
export { FAMOUS_REPOS };
// Public, canonical GitHub identifiers. User-supplied URLs never become fetch URLs.
export const HEX = /^[a-f0-9]{40}$/i;
const OWNER = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const REPO = /^[a-z\d_.-]{1,100}$/i;
const BAD_NAME = /^(\.|\.\.)$/;
const invalidPart = /[\\\x00-\x1f\x7f\uD800-\uDFFF]/u;
function names(owner,repo) {
  if (typeof owner!=='string'||typeof repo!=='string'||!OWNER.test(owner)||!REPO.test(repo)||BAD_NAME.test(repo))
    throw Error('That repository address is not valid. Use a GitHub owner and repository name.');
  return {owner,repo};
}
export function validPath(value) {
  return typeof value==='string' && value.length<=4096 && !invalidPart.test(value) &&
    value.split('/').every(p=>p&&p!=='.'&&p!=='..'&&(p.length<=255||[...p].length<=255));
}
export function validRef(value) {
  return typeof value==='string'&&value.length<=512&&value!=='@'&&!value.includes('..')&&!value.includes('@{')&&
    !/[~^:?*\[\\\s\x00-\x1f\x7f\uD800-\uDFFF]/u.test(value)&&!value.endsWith('.')&&
    value.split('/').every(p=>p&&!p.startsWith('.')&&!p.endsWith('.lock'));
}
function decodePart(value) {
  let decoded;
  try{decoded=decodeURIComponent(value)}catch{throw Error('Invalid encoded repository path.')}
  if(!decoded||decoded.includes('/')||!validPath(decoded)||/%[0-9a-f]{2}/i.test(decoded))
    throw Error('Invalid repository path.');
  return decoded;
}
export function parseRepo(input) {
  let value=String(input).trim();
  const website=/^https:\/\/github\.com\//i.test(value);
  if(website)value=value.slice('https://github.com/'.length);
  const parts=value.replace(/\/$/,'').split('/');
  if(parts.length<2||(!website&&parts.length!==2)||parts.length===3||(parts.length>2&&parts[2]!=='tree'))
    throw Error('Enter owner/repo, a GitHub repository URL, or its /tree/ref/path URL.');
  let [owner,repo]=parts;
  if(parts.length===2&&repo.endsWith('.git'))repo=repo.slice(0,-4);
  const result=names(owner,repo);
  if(parts.length===2)return result;
  // Raw # and ? mark a URL fragment/query; in real path components use percent encoding.
  if(parts.slice(3).some(p=>/[?#]/.test(p)))throw Error('Encode special characters in the repository path.');
  const treeParts=parts.slice(3).map(decodePart);
  if(!treeParts.length||treeParts.join('/').length>4096)
    throw Error('The repository tree URL has no valid revision.');
  return {...result,treeParts};
}
// A shared URL accepts identifiers, never arbitrary transport URLs or credentials.
// rev is authoritative and immutable; ref is informational when rev is present.
export function sharedTarget(search) {
  const q=new URLSearchParams(search);
  if(!q.has('repo'))return null;
  const supplied=q.get('repo');
  let parsed;
  try{if(/\s/.test(supplied))throw Error();parsed=parseRepo(supplied);}catch{throw Error('Invalid world link. Paste a public GitHub repository below.');}
  const repository=parsed.owner+'/'+parsed.repo;
  const rev=q.get('rev'), scan=q.get('scan'), file=q.get('file'), ref=q.get('ref'), path=q.get('path');
  if(['repo','rev','file','scan','ref','path'].some(k=>q.getAll(k).length>1)||(parsed.treeParts&&(rev!==null||ref!==null||path!==null))||
     (rev!==null&&!HEX.test(rev))||(file!==null&&!validPath(file))||(scan!==null&&scan!=='1')||
     (ref!==null&&!validRef(ref))||(path!==null&&!validPath(path))||
     (path!==null&&file!==null&&!file.startsWith(path+'/')))
    throw Error('Invalid world link. Paste a public GitHub repository below.');
  return {repository,revision:rev?.toLowerCase()||null,fresh:!!parsed.treeParts||scan==='1'||ref!==null||path!==null,file,
    ...(parsed.treeParts?{inputValue:supplied}:{}),
    ...(ref!==null?{ref}:{}),...(path!==null?{path}:{})};
}
export function displayTarget({repository,ref,path,revision}) {
  if(!ref&&!revision)return repository;
  return 'https://github.com/'+repository+'/tree/'+(revision||ref).split('/').map(encodeURIComponent).join('/')+
    (path?'/'+path.split('/').map(encodeURIComponent).join('/'):'');
}

// Report the same bounded sample in the page, worker and offline fixture runner.
export const LIMIT_WARNING='Scan limits omitted eligible files.';
export function coverageNote({scanned_files:n,total_files:m,truncated,tree_sampled:sampled}) {
  if(sampled)return 'Showing '+n+' of '+m+' discovered eligible '+(m===1?'file.':'files.')+
    ' This is a sampled tree, not the full repository. Use the local CLI for a larger map.';
  const count='Showing '+n+' of '+m+' eligible '+(m===1?'file.':'files.');
  if(truncated)return count+' Browser limits applied; use the local CLI for a larger map (up to 1,000 files).';
  return count+(n<m?' Binary or non-UTF-8 files were not mapped.':'');
}

// The scanner emits this note only for an earlier, separately confirmed
// revision. The detailed warning is also kept in exports and offline worlds.
const REVISION_FALLBACK='The default branch moved to ';
export function earlierRevisionWarning(requested,confirmed){
  return REVISION_FALLBACK+requested.slice(0,8)+
    '. Showing the verified source index at '+confirmed.slice(0,8)+' instead. Shared links use this revision.';
}
export function scanReadout(world,{prebuilt=false,rebuild=false}={}){
  const n=world.files.length,commit=world.repo.commit.slice(0,8);
  const count=n+' mapped '+(n===1?'file.':'files.');
  if(prebuilt)return {summary:count,details:'Prebuilt world · '+commit+'.'+
    (rebuild?' Build again below to scan the latest revision.':''),warnings:[]};
  const warnings=world.warnings.filter(w=>!world.repo.truncated||w!==LIMIT_WARNING);
  const earlier=warnings.some(w=>w.startsWith(REVISION_FALLBACK));
  const details=commit+' · '+world.regions.length+(world.regions.length===1?' region. ':' regions. ')+
    coverageNote(world.repo)+' No history in browser scans.'+(warnings.length?' '+warnings.join(' '):'');
  return {summary:count+(earlier?' Showing an earlier confirmed revision.':''),details,warnings};
}

export function randomRepository(current,random=Math.random){
  const entered=current.toLowerCase();
  // GitHub now returns react/react for the existing facebook/react picker.
  const selected=entered==='react/react'?'facebook/react':entered;
  const options=FAMOUS_REPOS.filter(name=>name.toLowerCase()!==selected);
  return options[Math.floor(random()*options.length)];
}
