// Small geometry, palette and DOM helpers shared by the map and its controls.

const THEMES = {
  overworld: {sea:'#2d7580', wave:'#539b9a', foam:'#b6d7aa', sand:'#d6b07b', cliff:'#8d7452', path:'#d7bd82', pathLight:'#edcf8d', pathDark:'#ab9365', ink:'#263d39', leaf:'#42815b', crown:'#71a760', tip:'#a7bd6b', shade:'#345f51', grass:['#94b570','#83a56f','#bbbe94','#a3bdad','#aba58c','#a3b76c'], grassDark:['#7b9f64','#6e9566','#a9ae88','#89a99d','#97957d','#8ca25e']},
  night: {sea:'#213958', wave:'#375575', foam:'#82a39f', sand:'#837d83', cliff:'#4d536a', path:'#93908c', pathLight:'#b3a796', pathDark:'#727582', ink:'#252c46',leaf:'#3d5b68',crown:'#517774',tip:'#7ca18a',shade:'#354556',grass:['#586e75','#506a6a','#747d82','#7c889a','#68677b','#5d7474'],grassDark:['#4d616d','#486063','#636d77','#6b798e','#5c5d70','#50686a']},
  autumn: {sea:'#487b81',wave:'#70a1a1',foam:'#d3d4ae',sand:'#e2ae70',cliff:'#9e7656',path:'#e1be80',pathLight:'#f3d08d',pathDark:'#bb956b',ink:'#493c3f',leaf:'#a95840',crown:'#d87e46',tip:'#f1ac57',shade:'#825642',grass:['#baa35f','#b39663','#c4aa84','#b2b6a3','#b29e83','#c4a85e'],grassDark:['#a68f53','#a38658','#ad9879','#9ca48e','#a08b74','#af9656']}
};
const BIOMES = ['Market Ward','Training Grounds','Archives','Workshops','Water Gardens','Watchtowers'];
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
function sprite(c,s,x,y,k,colors,flip=false){const width=s[0].length;
  for(let j=0;j<s.length;j++){const row=s[j];for(let i=0;i<row.length;){const ch=row[i];let end=i+1;while(end<row.length&&row[end]===ch)end++;if(colors[ch]){const px=Math.floor(x+(flip?width-end:i)*k),py=Math.floor(y+j*k);rect(c,px,py,Math.floor(x+(flip?width-i:end)*k)-px,Math.floor(y+(j+1)*k)-py,colors[ch]);}i=end;}}}

export { BIOMES, H, THEMES, W, btn, canvasText, clamp, cut, el, hash, leaf, list, noise, owns, pal, rect, replace, sprite, title };
