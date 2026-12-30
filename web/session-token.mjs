// No persistence beyond this tab's browser session and no URL or telemetry copy.
const KEY='repoquest.github.session-token';
export function readSessionToken(storage){
  try{return storage.getItem(KEY)||'';}catch{return '';}
}
export function saveSessionToken(storage,value){
  try{if(value)storage.setItem(KEY,value);else storage.removeItem(KEY);return true;}
  catch{return false;}
}
