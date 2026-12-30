// Small geometry, palette and DOM helpers shared by the map and its controls.

const THEMES = {
  overworld: {sea:'#2d7580', wave:'#539b9a', foam:'#b6d7aa', sand:'#d6b07b', cliff:'#8d7452', path:'#d7bd82', pathLight:'#edcf8d', pathDark:'#ab9365', ink:'#263d39', leaf:'#42815b', crown:'#71a760', tip:'#a7bd6b', shade:'#345f51', grass:['#94b570','#d3e0dc','#e1bb7c','#baa68a','#94b2a1','#a3b76c','#8c9d77'], grassDark:['#7b9f64','#a8c2c2','#c29a67','#a18f79','#789a8c','#8ca25e','#6f876f']},
  night: {sea:'#213958', wave:'#375575', foam:'#82a39f', sand:'#837d83', cliff:'#4d536a', path:'#93908c', pathLight:'#b3a796', pathDark:'#727582', ink:'#252c46',leaf:'#3d5b68',crown:'#517774',tip:'#7ca18a',shade:'#354556',grass:['#586e75','#8b9da9','#9c8a73','#898387','#628489','#5d7474','#667a75'],grassDark:['#4d616d','#718998','#857363','#726e78','#4c7179','#50686a','#536c66']},
  autumn: {sea:'#487b81',wave:'#70a1a1',foam:'#d3d4ae',sand:'#e2ae70',cliff:'#9e7656',path:'#e1be80',pathLight:'#f3d08d',pathDark:'#bb956b',ink:'#493c3f',leaf:'#a95840',crown:'#d87e46',tip:'#f1ac57',shade:'#825642',grass:['#baa35f','#dbdccc','#e7b174','#b7a086','#a4ab8c','#c4a85e','#93966b'],grassDark:['#a68f53','#b8c2b9','#c39664','#a18c73','#939c79','#af9656','#7c805f']}
};
const BIOMES = ['Woodland','Snowfields','Dune Archives','Artisan Town','Water Gardens','Watchtowers','Peat Marsh'];
const W = 384, H = 216;
const clamp = (n,a,b) => Math.max(a,Math.min(n,b));
const list = x => Array.isArray(x) ? x : [];
const title = s => s === '.' ? 'The Commons' : s;
const leaf = s => String(s).split('/').pop();
const cut = (s,n) => String(s).length>n ? String(s).slice(0,n-1)+'…' : String(s);
const hash = s => { let n=2166136261; for(const c of String(s)){n=Math.imul(n^c.codePointAt(0),16777619);} return n>>>0; };
const noise = (x,y,z=0) => { let a=Math.imul(x+193,374761393)^Math.imul(y-409,668265263)^z; a=Math.imul(a^(a>>>13),1274126177);return (a^(a>>>16))>>>0; };
const owns = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
function replace(el,...nodes){while(el.firstChild)el.removeChild(el.firstChild);el.append(...nodes);}
function pal(name){return owns(THEMES,name)?THEMES[name]:THEMES.overworld;}
function el(tag,cls,txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=txt;return n;}
function btn(label,fn,cls){const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;}
function rect(c,x,y,w,h,color){if(w<=0||h<=0)return;c.fillStyle=color;c.fillRect(Math.floor(x),Math.floor(y),Math.floor(w),Math.floor(h));}
// At native map resolution some platform monospace fonts rasterize underscores
// below a whole pixel. Paint the glyph explicitly at its measured advance,
// including centered/right-aligned captions and max-width-compressed labels.
function canvasText(c,value,x,y,max){
  const str=String(value);
  if(max===undefined)c.fillText(str,x,y);else c.fillText(str,x,y,max);
  if(!str.includes('_'))return;
  const width=c.measureText(str).width;
  const scale=max===undefined||width<=max?1:max/width;
  const align=c.textAlign,left=x-(align==='center'?width*scale/2:align==='right'||align==='end'?width*scale:0);
  for(let i=0;i<str.length;i++)if(str[i]==='_'){
    const a=left+c.measureText(str.slice(0,i)).width*scale;
    const b=left+c.measureText(str.slice(0,i+1)).width*scale;
    c.fillRect(Math.floor(a),Math.floor(y+1),Math.max(1,Math.round(b-a)-1),1);
  }
}
function sprite(c,s,x,y,k,colors,flip=false,rowShift=null){const width=s[0].length;
  for(let j=0;j<s.length;j++){const row=s[j],left=rowShift?x+k*rowShift(j):x;for(let i=0;i<row.length;){const ch=row[i];let end=i+1;while(end<row.length&&row[end]===ch)end++;if(colors[ch]){const px=Math.floor(left+(flip?width-end:i)*k),py=Math.floor(y+j*k);rect(c,px,py,Math.floor(left+(flip?width-i:end)*k)-px,Math.floor(y+(j+1)*k)-py,colors[ch]);}i=end;}}}

export { BIOMES, H, THEMES, W, btn, canvasText, clamp, cut, el, hash, leaf, list, noise, owns, pal, rect, replace, sprite, title };
