// Anonymous, bounded transport. No page-load requests to GitHub, tokens or proxies.
const BASE = 'https://api.github.com/repos/';
const HEX = /^[a-f0-9]{40}$/i;
const BAD_NAME = /^(\.|\.\.)$/;
const OWNER = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const REPO = /^[a-z\d_.-]{1,100}$/i;
export const LIMITS = Object.freeze({files: 80, fetches: 80, perFile: 128 * 1024, bytes: 2 * 1024 * 1024,
  treeBytes: 8 * 1024 * 1024, metaBytes: 1024 * 1024, timeout: 90000});
export function coverageNote({scanned_files:n,total_files:m,truncated}) {
  const count='Showing '+n+' of '+m+' eligible '+(m===1?'file.':'files.');
  if(truncated)return count+' Browser limits applied; use the local CLI for a larger map (up to 1,000 files).';
  return count+(n<m?' Binary or non-UTF-8 files were not mapped.':'');
}
export function parseRepo(input) {
  let value = String(input).trim();
  if (/^https:\/\/github\.com\//i.test(value)) value = value.slice('https://github.com/'.length);
  const parts = value.replace(/\/$/, '').split('/');
  if (parts.length !== 2) throw Error('Enter owner/repo or the repository’s https://github.com URL, without a branch or file path.');
  let [owner, repo] = parts;
  if (repo.endsWith('.git')) repo = repo.slice(0, -4);
  if (!OWNER.test(owner) || !REPO.test(repo) || BAD_NAME.test(repo)) throw Error('That repository address is not valid. Use a GitHub owner and repository name.');
  return {owner, repo};
}
function quotaMessage(response) {
  const reset = Number(response.headers.get('x-ratelimit-reset'));
  const retry = Number(response.headers.get('retry-after'));
  let when = '';
  if (Number.isFinite(reset) && reset < 8.64e12 && reset > Date.now() / 1000) when = ' Try after ' + new Date(reset * 1000).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) + '.';
  else if (retry > 0) when = ' Try again in ' + Math.ceil(retry / 60) + ' min.';
  return 'GitHub limited anonymous requests from this connection.' + when + ' Prebuilt worlds and the local CLI don’t need this quota.';
}
async function readBounded(res, cap) {
  // Fetch exposes a decoded stream, while Content-Length can be the
  // encoded wire size (even larger than a tiny file). Content-Encoding
  // need not be exposed by CORS. Bound the bytes we actually consume.
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader(), chunks = []; let length = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > cap) { await reader.cancel(); throw Error('Response exceeds the browser size limit. Use the local CLI.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const out = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}
const cache = new Map();
export function clearWorldCache() { cache.clear(); }
export async function scanGitHub(input, {core, fetcher=globalThis.fetch, signal, progress=()=>{}, limits=LIMITS}={}) {
  const {owner, repo} = parseRepo(input);
  // A smaller accepted-file limit may still require more than that many
  // reads: NUL/invalid UTF-8 blobs cost quota and bytes but aren't mapped.
  limits={...LIMITS,...limits};
  for (const [key, maximum] of Object.entries(LIMITS))
    if(!Number.isSafeInteger(limits[key])||limits[key]<0||limits[key]>maximum)
      throw Error('Browser scan budget exceeds the supported limit.');
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, {once:true});
  const timer = setTimeout(() => controller.abort(new Error('The scan timed out. Try a smaller repository or use the local CLI.')), limits.timeout);
  const prefix = BASE + owner + '/' + repo + '/';
  let remaining = Infinity;
  const checkAbort=()=>{if(controller.signal.aborted) throw controller.signal.reason || new DOMException('Scan cancelled.', 'AbortError');};
  async function request(url, cap, raw=false) {
    checkAbort();
    if (remaining < 1) throw Error('GitHub’s anonymous quota is exhausted. Try later, choose a prebuilt world, or use the local CLI.');
    let res;
    try {
      res = await fetcher(url, {credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
        headers:{Accept:raw ? '*/*' : 'application/vnd.github+json'}, signal:controller.signal});
    } catch (err) {
      checkAbort();
      throw Error('Could not reach GitHub. Check the connection and repository address, or use a prebuilt world.');
    }
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 429 || (res.status === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after')))) throw Error(quotaMessage(res));
      if (res.status === 403) throw Error('GitHub refused this anonymous request. Access restrictions or a secondary rate limit may apply. Try a prebuilt world or the local CLI.');
      if (res.status === 404) throw Error('Repository or revision not found. Only public repositories are available here.');
      if (res.status === 409) throw Error('This repository does not have a readable commit yet.');
      throw Error('GitHub returned HTTP ' + res.status + '. Nothing was saved. Try later or use the local CLI.');
    }
    if (res.headers.has('x-ratelimit-remaining')) {
      const num = Number(res.headers.get('x-ratelimit-remaining'));
      if (Number.isSafeInteger(num) && num >= 0) remaining = num;
    }
    const bytes = await readBounded(res, cap);
    checkAbort();
    if (raw) return bytes;
    try { return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes)); }
    catch { throw Error('GitHub returned unreadable repository metadata. Try later or use the local CLI.'); }
  }
  try {
    progress('Finding the repository…');
    const meta = await request(prefix.slice(0,-1), limits.metaBytes);
    if (meta.private !== false || !meta.default_branch || typeof meta.name !== 'string' || !REPO.test(meta.name)) throw Error('This demo only reads public GitHub repositories with a default branch.');
    const refs = await request(prefix + 'commits?sha=' + encodeURIComponent(meta.default_branch) + '&per_page=1', limits.metaBytes);
    const sha = refs[0]?.sha, tree = refs[0]?.commit?.tree?.sha;
    if (typeof sha !== 'string' || typeof tree !== 'string' || !HEX.test(sha) || !HEX.test(tree)) throw Error('GitHub did not return a pinned revision. Try a prebuilt world.');
    const key = [owner.toLowerCase(), meta.name, sha, limits.files, limits.fetches, limits.perFile, limits.bytes].join('/');
    checkAbort();
    if (cache.has(key)) { const world = cache.get(key); cache.delete(key); cache.set(key, world); return world; }
    progress('Reading the file tree…');
    const listing = await request(prefix + 'git/trees/' + tree + '?recursive=1', limits.treeBytes);
    if (!Array.isArray(listing.tree)) throw Error('GitHub returned no readable file tree.');
    if (listing.truncated) throw Error('GitHub truncated this repository’s tree. Use the local CLI for a reproducible world.');
    const eligible = listing.tree.filter(e => e && e.type === 'blob' && (e.mode === '100644' || e.mode === '100755') && core.eligible(e.path));
    eligible.sort((a,b) => core.compare(a.path,b.path));
    for (let i=0; i<eligible.length; i++) {
      const e=eligible[i];
      if (!Number.isSafeInteger(e.size) || e.size < 0 || typeof e.sha !== 'string' || !HEX.test(e.sha))
        throw Error('GitHub returned an invalid file entry.');
      if (i && e.path === eligible[i-1].path) throw Error('GitHub returned a duplicate file path.');
    }
    const ownLayout=core.repoquestLayout(eligible.map(e=>e.path));
    const candidates=ownLayout?eligible.filter(e=>!core.generatedOutput(e.path)):eligible;
    const records = new Map(); let bytes = 0, accepted = 0, requestLimited = false;
    // Limit attempts separately from valid text. Every read costs bytes.
    const filesByPath=new Map(candidates.map(e=>[e.path,e]));
    const sampling=candidates.length>Math.min(limits.files,limits.fetches)||candidates.reduce((n,e)=>n+(e.size<=limits.perFile?e.size:0),0)>limits.bytes;
    const plan=core.readPlan(filesByPath.keys(),meta.name,sampling);
    for (const candidate of plan) {
      const e=filesByPath.get(candidate);
      if (accepted >= limits.files) break;
      if (e.size > limits.perFile || bytes + e.size > limits.bytes) continue;
      if (records.size >= limits.fetches) { requestLimited = true; break; }
      progress('Reading files · ' + (records.size+1) + ' / ' + Math.min(candidates.length, limits.fetches));
      // The immutable commit and encoded path select the same bytes as the tree.
      // Raw delivery is the normal content route, never a fallback on a 403/429.
      const path = e.path.split('/').map(encodeURIComponent).join('/');
      const url = 'https://raw.githubusercontent.com/' + owner + '/' + repo + '/' + sha + '/' + path;
      if(!globalThis.crypto?.subtle)throw Error('File verification needs a secure context. Open the HTTPS demo, serve on localhost, or use a prebuilt world.');
      const data = await request(url, e.size, true);
      if (data.length !== e.size) throw Error('A file did not match its pinned tree entry. Try the local CLI.');
      // Compare Git's existing blob object ID, including its object header.
      const header=new TextEncoder().encode('blob '+data.length+'\0');
      const object=new Uint8Array(header.length+data.length);object.set(header);object.set(data,header.length);
      const digest=new Uint8Array(await globalThis.crypto.subtle.digest('SHA-1',object));
      checkAbort();
      if(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')!==e.sha.toLowerCase())
        throw Error('A file did not match its pinned tree entry. Try the local CLI.');
      records.set(e.path, data); bytes += data.length; const txt=core.readText(data);
      if(txt!==null){accepted++;plan.observeText(e.path,txt)}
    }
    checkAbort();
    const world = core.scan(records, {name:meta.name, commit:sha, maxFiles:limits.files, maxBytes:limits.bytes, perFile:limits.perFile});
    if (records.size < candidates.length) {
      world.repo.truncated = true;
      world.repo.total_files = candidates.length;
      if (!world.warnings.includes(core.LIMIT_WARNING)) world.warnings.unshift(core.LIMIT_WARNING);
    }
    if(requestLimited)world.warnings.push('Browser request budget omitted eligible files; use the local CLI for a larger map.');
    if (!world.files.length) throw Error('No supported text files fit the browser limits. Choose another repository or use the local CLI.');
    checkAbort();
    cache.set(key, world);
    while (cache.size > 3) cache.delete(cache.keys().next().value);
    return world;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
