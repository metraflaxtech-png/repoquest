// Rebuild the optional metadata index from observed syntax at the fixture
// revision. These blobs and tree IDs identify *projections*, not GitHub's
// unmodified objects. The transport still chooses the paths and links.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {decodeSurvey,resolutionBlockers} from '../web/survey.mjs';
import {rankSourceFacts} from '../web/surveys/rank.mjs';
import {eligible,readText} from '../web/scan.mjs';

export function recordedSurvey({commit,tree,sizes,sources,blobs},stream=null){
  const hints=rankSourceFacts(sources),files=[];
  for(const [path,source] of sources){
    const data=blobs.get(path),size=sizes.get(path);
    const sha=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
    const prefix=data.subarray(0,128*1024);
    const scanned=prefix.length<size?1+Math.max(prefix.lastIndexOf(10),prefix.lastIndexOf(13)):size;
    const text=readText(prefix,prefix.length<size);
    const lines=(text.match(/\n/g)||[]).length+Number(Boolean(text)&&!text.endsWith('\n'));
    files.push([path,sha,size,'100644',scanned,lines,0,source,hints.get(path)??0]);
  }
  assert.ok(files.length>80,'the planner must select among competing candidates');
  const js=files.some(([p])=>['JavaScript','TypeScript'].includes(eligible(p)));
  const blockers=js?resolutionBlockers(new Set(sizes.keys()),new Set(files.map(row=>row[0]))):null;
  const packed=gzipSync(JSON.stringify({version:1,commit,tree,totalFiles:sizes.size,files,other:[],...(js?{blockers}:{})}));
  const pin={commit,tree,digest:createHash('sha256').update(packed).digest('hex')};
  return async function survey({commit:actual,rootTree,signal}){
    assert.equal(commit,actual);assert.equal(tree,rootTree);
    const indexed=await decodeSurvey(new Response(stream?stream(packed):packed),pin,signal);
    assert.ok(indexed,'invalid recorded index');
    return {...indexed,knownPaths:[...sizes.keys()]};
  };
}
