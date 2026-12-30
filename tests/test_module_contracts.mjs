// Exercise individual mapping stages without a canvas, network or global API.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readPlan,browserReadPlan} from '../web/rank.mjs';
import {scan} from '../web/scan.mjs';
import {makeAtlas, streets} from '../skills/repoquest/assets/runtime/layout.mjs';
import {bossQuestions} from '../skills/repoquest/assets/runtime/guardians.mjs';
import {keeperNotes} from '../skills/repoquest/assets/runtime/dialogue.mjs';

test('rank seeds core packages before docs, retries missing seeds and promotes recorded imports',()=>{
  const paths=['docs/a.md','tests/probe.js','packages/core/main.js','packages/core/aa.js',
    'packages/ui/index.js','packages/ui/lib/runner.js','packages/ui/lib/zebra.js'];
  const plan=readPlan(paths,'fixture',true);
  assert.deepEqual(plan.planBatch(4),['packages/core/main.js','packages/ui/index.js']);
  plan.observeText('packages/ui/index.js',"import './lib/zebra.js';");
  plan.finishBatch(); // main.js could not be read; retry that source district.
  const retry=plan.planBatch(1); assert.deepEqual(retry,['packages/core/aa.js']);
  plan.observeText(retry[0],'export const code=0;');plan.finishBatch();
  assert.deepEqual(plan.planBatch(1),['packages/ui/lib/zebra.js']);
});

test('module boundaries retain actual links, notes and four-way guardian choices',()=>{
  const bytes=new TextEncoder(), rows=new Map();
  for(let n=0;n<6;n++){
    const p=n?'lib/'+n+'.js':'src/main.js';
    rows.set(p,bytes.encode((n===0?"import '../lib/1.js';\n":'')+
      'export const item'+n+'='+n+';\n'+'// TODO: tidy\n'.repeat(n)));
  }
  const world=scan(rows,{name:'crossing'}),a=makeAtlas(world),entry=a.lookup.get('src/main.js');
  const target=a.lookup.get('lib/1.js'),notes=keeperNotes(a,entry);
  assert.equal(notes.outgoing,'lib/1.js');
  assert.ok(notes.quote.includes(notes.tourQuote));
  assert.ok(notes.tourQuote.length<=155&&!notes.tourQuote.includes('…'));
  const road=streets(a,entry,target);
  assert.deepEqual(road[0],[entry.x,entry.y+5]);
  assert.deepEqual(road.at(-1),[target.x,target.y+5]);
  const qs=bossQuestions(a,entry,new Map());
  assert.ok(qs.length>0);
  for(const q of qs){
    assert.equal(new Set(q.options).size,4);
    const good=q.options.filter(x=>q.good.has(x));assert.equal(good.length,1);
    assert.ok(!q.prompt.toLowerCase().includes(good[0].toLowerCase()));
  }
  assert.deepEqual(bossQuestions(a,entry,new Map()),qs);
});

test('a streaming survey accounts for each already-started listed file once',()=>{
  const paths=['src/a.js','src/b.js','src/c.js','src/d.js'];
  const plan=browserReadPlan(paths,'fixture',4,()=>true,['src/a.js','missing.js','src/b.js','src/a.js']);
  assert.deepEqual(plan.planBatch(4).sort(),['src/c.js','src/d.js']);
  const one=browserReadPlan(paths,'fixture',4,()=>true,'src/a.js');
  assert.deepEqual(one.planBatch(4).sort(),['src/b.js','src/c.js','src/d.js']);
});
