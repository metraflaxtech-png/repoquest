// Turn one file’s observed facts into keeper dialogue and field notes.
import { list } from './shared.mjs';

const observedLines=f=>f.lines+' '+(f.lines===1?'line':'lines')+(f.scanned_bytes!=null?' in the prefix':'');

const HISTORY_REDACTION='History names and commit subjects use best-effort redaction. Review before sharing or use --no-history.';
function keeperNotes(a,o){
  const f=o.f, symbols=list(f.symbols).filter(v=>v&&typeof v.name==='string'&&typeof v.kind==='string'),
    outgoing=list(f.imports).filter(p=>a.lookup.has(p)), incoming=list(f.imported_by).filter(p=>a.lookup.has(p));
  const symbol=v=>v.kind+' '+v.name;
  const lines=observedLines(f);
  const size=lines+(f.scanned_bytes!=null?' · '+f.scanned_bytes+' of '+f.bytes+' bytes':
    Number.isInteger(f.bytes)&&f.bytes>=0?' · '+f.bytes+' '+(f.bytes===1?'byte':'bytes'):'');
  const todoCount=(f.todos||0)+' '+(f.todos===1?'marker':'markers')+(f.scanned_bytes!=null?' in the prefix':'');
  const exports=list(f.exports).filter(v=>typeof v==='string').slice(0,16);
  const summary=typeof f.summary==='string'&&Array.from(f.summary).length<=144?f.summary:'';
  const places={tower:'entry-point tower',library:'library',forge:'build forge',lab:'test lab',market:'API market',ruin:'archive ruin',castle:'module keep',house:'lodge'};
  const role=places[o.role]||'lodge', notes=[];
  if(summary){
    const source=f.language==='Markdown'?'heading':'note';
    notes.push('The opening '+source+' in this '+role+' reads: ‘'+summary+'’');
  }
  if(exports.length)notes.push((summary?'This file':'This '+role)+' exports '+exports.slice(0,2).join(' and ')+'.');
  else if(symbols.length)notes.push('Look inside this '+role+' for '+symbols.slice(0,2).map(symbol).join(' and ')+'.');
  const route=p=>p.length<=96?p:'…'+p.slice(-94);
  if(outgoing.length)notes.push((notes.length?'Follow the import':'From this '+role+', follow the import')+' to '+route(outgoing[0])+'.');
  if(incoming.length)notes.push('To see who imports this '+(notes.length?'file':role)+', open '+route(incoming[0])+'.');
  if(!notes.length){
    const folder=f.path.includes('/')?f.path.slice(0,f.path.lastIndexOf('/')):'the repository root';
    notes.push('This '+(f.language||'text')+' '+role+' is in '+route(folder)+'.');
    if(f.todos)notes.push('Look for '+todoCount+' in the TODO chest.');
    else notes.push('No local import trail was recorded here.');
  }
  const preview=(items,format)=>items.length?items.slice(0,2).map(format).join(' · ')+(items.length>2?' (+'+(items.length-2)+' more)':''):'None recorded';
  // In the flythrough, finish one thought instead of clipping the full ledger.
  const tourQuote=notes.find(note=>Array.from(note).length<=155&&!note.includes('…')) ||
    ('This '+role+' has '+outgoing.length+' mapped outgoing '+(outgoing.length===1?'import.':'imports.'));
  return {quote:notes.join(' '),tourQuote,size,todoCount,symbols:preview(symbols,symbol),outgoing:preview(outgoing,p=>p),incoming:preview(incoming,p=>p)};
}

export { observedLines, HISTORY_REDACTION, keeperNotes };
