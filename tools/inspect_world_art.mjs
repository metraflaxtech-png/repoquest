// Inspect the same atlas/encounters exposed by the playable page. No network.
// node tools/inspect_world_art.mjs world.json [standalone-world.html ...]
import {readFileSync} from 'node:fs';
import {makeAtlas} from '../skills/repoquest/assets/runtime/layout.mjs';
import {guardian,tourChallenges} from '../skills/repoquest/assets/runtime/guardians.mjs';
if(!process.argv[2])throw Error('Pass a scanned world JSON or exported HTML file.');
for(const path of process.argv.slice(2)){
  const text=readFileSync(path,'utf8'),src=text.trimStart().startsWith('<')?
    text.split('id="repoquest-data">')[1]?.split('</script>')[0]:text;
  if(!src)throw Error('No embedded world in '+path);
  const data=JSON.parse(src),world=data.world||data,a=makeAtlas(world);
  tourChallenges(a,world);
  const s=a.start?.r.landscape,guardians=[...a.guardians].map(o=>({path:o.f.path,role:o.role,design:guardian(o).name}));
  console.log(JSON.stringify({repo:world.repo.name,commit:world.repo.commit,files:world.files.length,
    signature:s?{name:s.name,landmark:s.landmark,texture:s.texture,weather:s.weather,turf:s.turf}:null,
    distinctGuardians:new Set(guardians.map(o=>o.design)).size,guardians}));
}
