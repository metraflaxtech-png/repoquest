import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {standalone} from './export.mjs';
import {scan} from './scan.mjs';
import {runtimeSource} from '../tests/runtime-source.mjs';

const load=path=>readFileSync(new URL('../skills/repoquest/assets/'+path,import.meta.url),'utf8');
const assets={template:load('template.html'),css:load('runtime/engine.css'),js:runtimeSource};
test('browser export uses the standalone template and round trips scanned file names',()=>{
  const w=scan(new Map([['@@TITLE@@-<&>.py',new TextEncoder().encode('# test')]]),{name:'Map'});
  const html=standalone(w,'night',assets);
  assert(html.includes('repoquest:world:v1'));assert(html.includes('data-palette="night"'));
  assert(html.includes('<title>Map · RepoQuest</title>'));assert(html.includes('<script>'+assets.js+'</script>'));
  assert(!html.includes('src="./'));assert(!html.includes('href="./'));assert(html.includes("default-src 'none'"));
  const data=html.match(/id="repoquest-data">([^<]*)<\/script>/)[1];
  assert.deepEqual(JSON.parse(data),{world:w,theme:'night',lore:{npc:{},quests:[]}});
  assert(!data.includes('<'));assert(!data.includes('>'));assert(!data.includes('&'));
  assert.throws(()=>standalone(w,'other',assets),/palette/);
});
