// Only the site-owned template and runtime code enter executable HTML contexts.
export function standalone(world, theme, assets) {
  if (!['overworld','night','autumn'].includes(theme) || world.schema_version !== 1)
    throw Error('Unsupported world or palette.');
  const name = world.repo.name;
  const escape = {'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'};
  const title = name.replace(/[&<>'"]/g, c => escape[c]);
  if (/<\/script|<!--|<script/i.test(assets.js) || /<\/style/i.test(assets.css))
    throw Error('The runtime contains an invalid template delimiter.');
  const payload = JSON.stringify({world,theme,lore:{npc:{},quests:[]}})
    .replace(/[<>&\u2028\u2029]/g, c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
  const parts = {JS:assets.js,CSS:assets.css,TITLE:title,THEME:theme,DATA:payload};
  return assets.template.replace(/@@(JS|CSS|TITLE|THEME|DATA)@@/g, (_,key)=>parts[key]);
}
