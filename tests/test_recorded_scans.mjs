// Replay real GitHub tree shapes and byte budgets through the production transport.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import * as core from '../web/scan.mjs';
import {clearWorldCache, LIMITS, scanGitHub} from '../web/github.mjs';

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', {value:webcrypto});
const samples = [
  ['click', 'src/click/'],
  ['is', 'source/'],
  ['requests', 'src/requests/'],
  ['express', 'lib/'],
  ['ripgrep', 'crates/'],
];
// Each pair is independently visible in the original revision. Multiple Rust
// witnesses allow different district allocations within the 80-file budget.
const witnesses = {
  click: ['src/click/__init__.py -> src/click/decorators.py'],
  requests: ['src/requests/api.py -> src/requests/sessions.py'],
  express: ['lib/express.js -> lib/application.js'],
  ripgrep: [
    'crates/core/main.rs -> crates/core/messages.rs',
    'crates/core/main.rs -> crates/core/logger.rs',
    'crates/ignore/src/lib.rs -> crates/ignore/src/gitignore.rs',
    'crates/globset/src/lib.rs -> crates/globset/src/glob.rs',
  ],
};
const original = process.env.REPOQUEST_RECORDED_SOURCES;
const gitBlob = data => createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex');

function snapshot(name) {
  const href = new URL('./fixtures/recorded-scans/' + name + '.json.gz', import.meta.url);
  return JSON.parse(gunzipSync(readFileSync(href)));
}

// The offline replay stores original tree paths, modes, sizes and object IDs,
// but no complete third-party implementations. Raw-response blobs are padded
// projections of observed module declarations and receive their own object IDs.
// Set REPOQUEST_RECORDED_SOURCES to replay original pinned checkout bytes instead.
function replay(f) {
  const bodies = new Map(), attempted = [];
  const tree = f.rows.map(([p, type, mode, oid, size]) => {
    const entry = {path:p, type, mode, sha:oid};
    if (size !== null) entry.size = size;
    if (!original && type === 'blob' && ['100644','100755'].includes(mode)
        && core.eligible(p) && (size <= LIMITS.perFile || core.canSamplePrefix(p))) {
      const data = Buffer.alloc(Math.min(size,LIMITS.perFile), 32);
      if (f.nontext.includes(p)) data[0] = 0;
      else {
        const lines=f.modules[p]||[];
        const text = Buffer.from(lines.join('\n')+(size>LIMITS.perFile&&lines.length?'\n':''));
        assert.ok(text.length <= data.length, 'projection exceeds recorded size: ' + p);
        text.copy(data);
      }
      bodies.set(p, data);
      if(size<=LIMITS.perFile)entry.sha = gitBlob(data);
    }
    return entry;
  });
  const prefix = 'https://api.github.com/repos/' + f.repo;
  const raw = 'https://raw.githubusercontent.com/' + f.repo + '/' + f.commit + '/';
  const byPath = new Map(tree.map(e=>[e.path,e]));
  function json(value) { return new Response(JSON.stringify(value)); }
  async function fetcher(url, options) {
    if (url === prefix) return json({name:f.repo.split('/')[1], default_branch:'recorded', private:false});
    if (url === prefix + '/commits?sha=recorded&per_page=1') return json([{sha:f.commit,commit:{tree:{sha:f.tree}}}]);
    if (url === prefix + '/git/trees/' + f.tree + '?recursive=1') return json({sha:f.tree,truncated:false,tree});
    assert.ok(url.startsWith(raw), 'unexpected request');
    const p = decodeURIComponent(url.slice(raw.length)); attempted.push(p);
    const e = byPath.get(p);
    assert.ok(e && e.type==='blob' && (e.size<=LIMITS.perFile || core.canSamplePrefix(p)), 'unexpected raw path: ' + p);
    const data = original ? readFileSync(path.join(original,f.repo.split('/')[1],p)) : bodies.get(p);
    if(original||e.size<=LIMITS.perFile){assert.equal(data?.length,e.size);assert.equal(gitBlob(data),e.sha)}
    if(e.size>LIMITS.perFile){
      const range=new Headers(options.headers).get('Range');
      assert.equal(range,'bytes=0-'+(LIMITS.perFile-1));
      return new Response(data.subarray(0,LIMITS.perFile),{status:206,headers:{'Content-Range':'bytes 0-'+(LIMITS.perFile-1)+'/'+e.size}});
    }
    return new Response(data);
  }
  return {fetcher, attempted};
}

for (const [name, corePrefix] of samples) {
  test('recorded browser scan: ' + name, async t => {
    const f = snapshot(name), {fetcher,attempted} = replay(f);
    clearWorldCache();
    const world = await scanGitHub(f.repo, {core, fetcher});
    const files = new Set(world.files.map(v=>v.path));
    const sources = [...files].filter(p=>p.startsWith(corePrefix) && /\.(?:py|[tj]s|rs)$/.test(p));
    const links = new Set(world.files.flatMap(r=>r.imports.map(to=>{
      assert.ok(files.has(to), 'road target outside selected world');
      return r.path + ' -> ' + to;
    })));
    t.diagnostic(world.repo.scanned_files + '/' + world.repo.total_files + ' files; ' + sources.length +
      ' core sources; ' + links.size + ' distinct local roads; ' + attempted.length + ' reads');
    assert.equal(world.repo.commit, f.commit);
    assert.ok(attempted.length <= LIMITS.fetches);
    assert.ok(sources.length > 0, 'missing real code under ' + corePrefix);
    if (name === 'click') {
      assert.ok(sources.length >= 10, 'expected core package coverage, not one token source file');
      const row=world.files.find(r=>r.path==='src/click/core.py');
      assert.equal(row?.bytes,173671);
      assert.ok(row.scanned_bytes>0 && row.scanned_bytes<=LIMITS.perFile);
      assert.ok(row.imports.includes('src/click/decorators.py'), 'bounded core.py import is missing');
    }
    if (name === 'ripgrep') {
      assert.ok(new Set(sources.map(p=>p.split('/')[1])).size >= 4, 'one crate swallowed the whole budget');
    }
    if (name === 'is') {
      // Five TypeScript files and four distinct local dependencies exist across this whole revision.
      assert.deepEqual([...links].sort(), [
        'source/index.ts -> source/types.ts',
        'test/test.ts -> source/index.ts',
        'test/test.ts -> source/utilities.ts',
        'test/type-tests.ts -> source/index.ts',
      ]);
    } else {
      assert.ok(links.size >= 10, 'expected at least ten distinct resolved local roads');
      assert.ok(witnesses[name].some(pair=>links.has(pair)), 'no independently recorded source import was resolved');
    }
  });
}
