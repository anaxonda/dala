// Styles and script of the HTML reader (see reader.ts). Kept as constants so
// the script's hash is fixed: the website allows exactly this inline script.

import { LOOKUP_CSS, LOOKUP_SCRIPT } from "./reader-lookup.ts";

export { READER_CSS, READER_SCRIPT };

const READER_CSS = `
:root{--bg:#15171a;--panel:#1c1f23;--text:#e6e2da;--muted:#9a958c;--line:#2c3036;--accent:#d9a55b;--mark:#5c4a1e;--hover:#20242a;--fs:20px;--lh:1.6;--measure:44em;--main:1180px;--font:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,"Noto Serif","Liberation Serif","DejaVu Serif",serif}
@media (prefers-color-scheme: light){:root[data-theme=auto]{--bg:#fbfaf7;--panel:#f3f1ec;--text:#22201c;--muted:#6f6a61;--line:#e2ded6;--accent:#9a5d12;--mark:#f6e3a8;--hover:#f2efe8}}
:root[data-theme=light]{--bg:#fbfaf7;--panel:#f3f1ec;--text:#22201c;--muted:#6f6a61;--line:#e2ded6;--accent:#9a5d12;--mark:#f6e3a8;--hover:#f2efe8}
:root[data-theme=sepia]{--bg:#f4ecd8;--panel:#ebe1c8;--text:#3b3226;--muted:#7a6b55;--line:#dccfb2;--accent:#8a4b12;--mark:#ecd28b;--hover:#eee3c9}
*{box-sizing:border-box}
html{scroll-padding-top:64px}
body{margin:0;background:var(--bg);color:var(--text);font:var(--fs)/var(--lh) var(--font);-webkit-font-smoothing:antialiased}
button,input{font:14px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--text)}
#progress{position:fixed;top:0;left:0;right:0;height:3px;z-index:30}
#progress div{height:100%;width:0;background:var(--accent);transition:width .2s}
.bar{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:8px;padding:10px 16px;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.bar button{background:transparent;border:1px solid var(--line);border-radius:8px;padding:6px 10px;cursor:pointer}
.bar button:hover{background:var(--hover)}
.bar-title{flex:1;min-width:0;font:600 14px system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--muted)}
#search{width:180px;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:6px 10px}
#search-count{font:12px system-ui,sans-serif;color:var(--muted);min-width:3em}
.seg{display:flex}
.breaks-lines .pb{display:block;height:.55em}
.breaks-none .pb span,.breaks-lines .pb span{display:none}
#breaks.lines,#breaks.slash{color:var(--accent)}
.seg button{border-radius:0;margin-left:-1px}
.seg button:first-child{border-radius:8px 0 0 8px}
.seg button:last-child{border-radius:0 8px 8px 0}
.seg button.on{background:var(--panel);color:var(--accent)}
#toc{position:fixed;top:0;bottom:0;left:0;width:300px;max-width:85vw;z-index:40;background:var(--panel);border-right:1px solid var(--line);overflow:auto;transform:translateX(-100%);transition:transform .2s;padding:16px 0}
body.toc-open #toc{transform:none}
.toc-head{font:600 13px system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);padding:0 20px 8px}
#toc ol{list-style:none;margin:0;padding:0}
#toc a{display:block;padding:6px 20px;color:var(--text);text-decoration:none;font:15px/1.35 system-ui,sans-serif}
#toc li.d1 a{padding-left:36px;font-size:14px;color:var(--muted)}
#toc a:hover{background:var(--hover)}
#toc a.here{color:var(--accent);box-shadow:inset 3px 0 var(--accent)}
main{max-width:var(--main);margin:0 auto;padding:24px 24px 80px}
.titlepage{text-align:center;padding:56px 0 40px;border-bottom:1px solid var(--line);margin-bottom:32px}
.made-with{font-size:.8em;color:var(--muted);margin-top:1.4em}.made-with a{color:inherit}
.banner{display:block;text-align:center;padding:10px 16px;background:var(--panel);color:var(--accent);border-bottom:1px solid var(--line);text-decoration:none;font-family:system-ui,sans-serif;font-size:15px}
.banner:hover{text-decoration:underline}
@media print{.banner,.made-with{display:none}}
.titlepage h1{font-size:2.2em;line-height:1.15;margin:0 0 .3em;font-weight:500}
.author{font-size:1.15em;margin:0;color:var(--muted)}
.langs{font:13px system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-top:1.4em}
.tgt.mt::before,.mt-tag{content:"MT";display:inline-block;font:600 10px system-ui,sans-serif;letter-spacing:.06em;color:var(--accent);border:1px solid var(--line);border-radius:4px;padding:0 4px;margin-right:.5em;vertical-align:.15em;font-style:normal}
.mt-note{display:inline-block;font:13px system-ui,sans-serif;color:var(--accent);border:1px solid var(--line);border-radius:999px;padding:4px 12px}
.chapter{padding-top:8px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:40px;padding:6px 12px;margin:0 -12px;border-radius:8px}
.pair:hover{background:var(--hover)}
/* long books: a block of paragraphs is laid out only when scrolled near */
.blk{content-visibility:auto;contain-intrinsic-size:auto 2500px}
@media print{.blk{content-visibility:visible}}
.src,.tgt{margin:0 0 .6em}
.tgt{font-style:italic;color:var(--muted)}
.tgt em,.tgt i{font-style:normal}
.pair.heading{margin-top:1.6em}
.pair.heading .src,.pair.heading .tgt{font-weight:600;font-size:1.15em;font-style:normal}
.solo{max-width:48em;margin:.4em auto}
h1.solo,h2.solo,h3.solo{font-weight:500;text-align:center;margin:1.6em auto .8em}
.fn{font-size:.82em;line-height:1.5;color:var(--muted);border-left:2px solid var(--line);padding-left:.9em;margin:.2em auto 1.3em}
aside.fn{display:block;max-width:48em}
.pair.fn .src,.pair.fn .tgt{font-size:inherit}
.src a.fnref,.solo a.fnref,.tgt a.fnref,a.fnref{font:600 .68em system-ui,sans-serif;vertical-align:super;line-height:0;color:var(--accent);text-decoration:none;padding:0 .15em;border:0}
.src a.fnref:hover,.solo a.fnref:hover,a.fnref:hover{text-decoration:underline}
.src a.fnback,.solo a.fnback,a.fnback{color:var(--muted);text-decoration:none;border:0;margin-left:.3em}
#fnpop{position:absolute;z-index:40;width:max-content;max-width:min(34em,calc(100vw - 16px));background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 32px rgba(0,0,0,.35);padding:.8em 1em .7em;font-size:.88em;line-height:1.5}
#fnpop .tgt{display:block!important;margin-top:.5em;padding-left:.8em;border-left:2px solid var(--line);font-style:italic;color:var(--muted)}
#fnpop .tgt.none{display:none!important}
#fnpop .go{display:inline-block;margin-top:.5em;font:13px system-ui,sans-serif;color:var(--accent);text-decoration:none;border:0}
@media (max-width:600px){#fnpop{position:fixed;left:8px!important;right:8px;bottom:8px;top:auto!important;width:auto;max-width:none;max-height:45vh;overflow:auto}}
@media print{#fnpop,a.fnback{display:none}}
.img{text-align:center;margin:1.2em 0}
.img img{max-width:100%;max-height:70vh;height:auto;border-radius:4px}
mark{background:var(--mark);color:inherit;border-radius:2px}
mark.cur{outline:2px solid var(--accent)}
body.layout-alt .pair,body.layout-reveal .pair{grid-template-columns:1fr;gap:0;max-width:var(--measure);margin-left:auto;margin-right:auto}
body.layout-alt .tgt{margin-top:-.2em;padding-left:1em;border-left:2px solid var(--line)}
body.layout-reveal .tgt{display:none}
body.layout-reveal .pair{cursor:pointer}
body.layout-reveal .pair.shown .tgt{display:block;padding-left:1em;border-left:2px solid var(--accent)}
.chapter-nav{display:flex;justify-content:space-between;gap:12px;margin:48px 0 24px}
.chapter-nav button{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:10px 16px;cursor:pointer}
footer{text-align:center;font:12px system-ui,sans-serif;color:var(--muted);margin-top:40px}
footer a{color:var(--muted)}
.src a,.solo a,.tgt a{color:var(--accent);text-decoration:none;border-bottom:1px solid color-mix(in srgb,var(--accent) 40%,transparent)}
.src a:hover,.solo a:hover{border-bottom-color:var(--accent)}
:target,.flash{animation:flash 1.6s ease-out}@keyframes flash{from{background:var(--mark)}to{background:transparent}}
@media (max-width:1100px){.bar-title{visibility:hidden}}
#define svg{width:1.15em;height:1.15em;vertical-align:-.22em;fill:currentColor}#define.on{color:var(--accent);border-color:var(--accent)}
#text-settings{font-family:Georgia,serif;font-size:15px}#text-settings[aria-expanded=true]{color:var(--accent);border-color:var(--accent)}
#textset{position:fixed;top:58px;right:12px;z-index:45;width:min(19em,calc(100vw - 24px));background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:12px;box-shadow:0 10px 32px rgba(0,0,0,.35);padding:12px 14px;font:14px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}
#textset[hidden]{display:none}#textset .row{margin:6px 0 10px}#textset .row>span{display:block;color:var(--muted);font-size:12px;margin-bottom:4px}
#textset .opts{display:grid;grid-auto-flow:column;grid-auto-columns:1fr}#textset .opts button{background:transparent;border:1px solid var(--line);margin-left:-1px;padding:6px 4px;cursor:pointer;border-radius:0}#textset .opts button:first-child{border-radius:8px 0 0 8px;margin-left:0}#textset .opts button:last-child{border-radius:0 8px 8px 0}
#textset .opts button.on{background:var(--bg);color:var(--accent)}#textset .size{min-width:3.2em;text-align:center;font-variant-numeric:tabular-nums}
@media print{#textset{display:none}}
@media (max-width:760px){
 .pair{grid-template-columns:1fr;gap:0}
 body.layout-side .pair{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;padding:6px 4px;margin:0 -4px}
 body.layout-side .src,body.layout-side .tgt{font-size:.82em;line-height:1.5;-webkit-hyphens:auto;hyphens:auto;overflow-wrap:break-word}
 html{scroll-padding-top:100px}.bar{flex-wrap:wrap;row-gap:6px;padding:8px 12px}#search{flex:1 1 120px;width:auto}.bar-title{display:none}
 .seg button{padding:6px 7px}.bar button{padding:6px 8px}
 main{padding:16px 16px 80px}
}
@media print{
 .bar,#toc,#progress,.chapter-nav,footer{display:none}
 body{background:#fff;color:#000;font-size:11pt}
 body.layout-reveal .tgt{display:block}
 .tgt{color:#444}.pair{break-inside:avoid}
}
${LOOKUP_CSS}`;

const READER_SCRIPT = `(function(){
var d=document,b=d.body,root=d.documentElement;
d.querySelectorAll(".blk[data-h]").forEach(function(x){x.style.containIntrinsicSize="auto "+x.getAttribute("data-h")+"em"});
var bookId=root.getAttribute("data-book-id"),key=bookId?"bt:lib:"+bookId:"bt:"+location.pathname.split("/").pop()+":"+d.title;
var pairs=null,store={get:function(k){try{return localStorage.getItem(key+":"+k)}catch(e){return null}},set:function(k,v){try{localStorage.setItem(key+":"+k,v)}catch(e){}}};
// The paragraph just under the toolbar, found by asking what's on screen there
// (cheap, and right even while far-off blocks haven't been laid out).
function topPair(){if(!pairs)return null;var bar=d.querySelector(".bar"),y0=bar?bar.getBoundingClientRect().bottom+4:90,m=d.querySelector("main"),mr=m?m.getBoundingClientRect():{left:0,width:innerWidth};
 for(var y=y0;y<y0+innerHeight/2;y+=10){for(var k=0;k<3;k++){var e=d.elementFromPoint(mr.left+mr.width*[0.3,0.5,0.75][k],y),pr=e&&e.closest&&e.closest(".pair");if(pr)return pr}}var lo=0,hi=pairs.length-1,best=null;while(lo<=hi){var mid=(lo+hi)>>1;if(pairs[mid].getBoundingClientRect().top<=90){best=pairs[mid];lo=mid+1}else hi=mid-1}return best||pairs[0]||null}
// Keeps the paragraph at the top of the screen in place while the page
// changes under it, for a few frames, as blocks above take their real height.
function hold(a,where){if(!a)return;var n=0,still=0;(function step(){var r=a.getBoundingClientRect(),want=where(r),dy=Math.round(r.top-want);if(Math.abs(dy)>1){scrollBy(0,dy);still=0}else still++;if(still<3&&n++<20)requestAnimationFrame(step)})()}
function setLayout(name){var a=topPair(),r,ratio=0;if(a){r=a.getBoundingClientRect();ratio=r.height>0?Math.min(1,Math.max(0,(90-r.top)/r.height)):0}
 b.classList.remove("layout-side","layout-alt","layout-reveal");b.classList.add("layout-"+name);
 hold(a,function(r2){return 90-ratio*r2.height});
 d.querySelectorAll(".seg button").forEach(function(x){x.classList.toggle("on",x.dataset.layout===name)});store.set("layout",name)}
setLayout(store.get("layout")||(innerWidth<760?"alt":"side"));
d.querySelectorAll(".seg button").forEach(function(x){x.onclick=function(){setLayout(x.dataset.layout)}});
// Text settings: size, font, line spacing, width and theme, in one panel.
// Older files had separate A−, A+ and theme buttons; they're swapped for it.
var TEXT={font:{serif:'"Iowan Old Style","Palatino Linotype",Palatino,Georgia,"Noto Serif","Liberation Serif","DejaVu Serif",serif',classic:'Georgia,"Times New Roman",Times,"Liberation Serif",serif',sans:'system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif'},
 lh:{tight:"1.4",normal:"1.6",loose:"1.85"},width:{narrow:["36em","960px"],normal:["44em","1180px"],wide:["58em","1560px"]},theme:["auto","dark","light","sepia"]};
var NAMES={serif:"Book",classic:"Classic",sans:"Sans",tight:"Tight",normal:"Normal",loose:"Loose",narrow:"Narrow",wide:"Wide",auto:"Auto",dark:"Dark",light:"Light",sepia:"Sepia"};
var ts={fs:Number(store.get("fs"))||20,font:store.get("font")||"serif",lh:store.get("lh")||"normal",width:store.get("width")||"normal",theme:store.get("theme")||"auto"};
function keepPlace(fn){var a=topPair(),top=a?a.getBoundingClientRect().top:0;fn();hold(a,function(){return top})}
function applyText(){ts.fs=Math.max(14,Math.min(30,ts.fs));if(!TEXT.font[ts.font])ts.font="serif";if(!TEXT.lh[ts.lh])ts.lh="normal";if(!TEXT.width[ts.width])ts.width="normal";if(TEXT.theme.indexOf(ts.theme)<0)ts.theme="auto";
 var s=root.style;s.setProperty("--fs",ts.fs+"px");s.setProperty("--font",TEXT.font[ts.font]);s.setProperty("--lh",TEXT.lh[ts.lh]);s.setProperty("--measure",TEXT.width[ts.width][0]);s.setProperty("--main",TEXT.width[ts.width][1]);root.dataset.theme=ts.theme;
 for(var k in ts)store.set(k,String(ts[k]));
 if(panel){panel.querySelector(".size").textContent=ts.fs+" px";panel.querySelectorAll(".opts button[data-k]").forEach(function(x){x.classList.toggle("on",String(ts[x.dataset.k])===x.dataset.v)})}}
function setFs(v){keepPlace(function(){ts.fs=v;applyText()})}
var tbtn=d.getElementById("text-settings"),panel=null;
["font-down","font-up","theme"].forEach(function(id){var x=d.getElementById(id);if(x){if(!tbtn){tbtn=d.createElement("button");tbtn.id="text-settings";x.parentNode.insertBefore(tbtn,x)}x.remove()}});
if(tbtn){tbtn.textContent="Aa";tbtn.title="Text: size, font, spacing, theme";tbtn.setAttribute("aria-label","Text settings");tbtn.setAttribute("aria-expanded","false");
 panel=d.createElement("div");panel.id="textset";panel.hidden=true;panel.setAttribute("role","dialog");panel.setAttribute("aria-label","Text settings");
 function row(label,k,vals){return '<div class="row"><span>'+label+'</span><div class="opts">'+vals.map(function(v){return '<button data-k="'+k+'" data-v="'+v+'">'+NAMES[v]+'</button>'}).join("")+'</div></div>'}
 panel.innerHTML='<div class="row"><span>Size</span><div class="opts"><button data-fs="-1" aria-label="Smaller text">A−</button><button class="size" disabled></button><button data-fs="1" aria-label="Larger text">A+</button></div></div>'+
  row("Font","font",["serif","classic","sans"])+row("Spacing","lh",["tight","normal","loose"])+row("Width","width",["narrow","normal","wide"])+row("Theme","theme",TEXT.theme);
 b.appendChild(panel);
 panel.addEventListener("click",function(e){var x=e.target.closest("button");if(!x)return;e.stopPropagation();
  if(x.dataset.fs){setFs(ts.fs+Number(x.dataset.fs))}else if(x.dataset.k){var k=x.dataset.k,v=x.dataset.v;keepPlace(function(){ts[k]=v;applyText()})}});
 function showPanel(on){if(on){var bar=d.querySelector(".bar");panel.style.top=Math.round((bar?bar.getBoundingClientRect().bottom:50)+6)+"px"}panel.hidden=!on;tbtn.setAttribute("aria-expanded",on?"true":"false")}
 tbtn.onclick=function(e){e.stopPropagation();showPanel(panel.hidden)};
 d.addEventListener("click",function(e){if(!panel.hidden&&!e.target.closest("#textset,#text-settings"))showPanel(false)});
 d.addEventListener("keydown",function(e){if(e.key==="Escape"&&!panel.hidden){showPanel(false)}})}
applyText();
var breakModes=["lines","slash","none"],breakNames={lines:"new lines",slash:"shown as /",none:"hidden"},breaks=store.get("breaks");if(breakModes.indexOf(breaks)<0)breaks="lines";
function setBreaks(m){breakModes.forEach(function(x){b.classList.toggle("breaks-"+x,x===m)});breaks=m;var e=d.getElementById("breaks");e.className=m;e.textContent=m==="slash"?"¶/":"¶";e.title="Paragraph breaks in translations: "+breakNames[m]+" (P)";store.set("breaks",m)}
setBreaks(breaks);
d.getElementById("breaks").onclick=function(){keepPlace(function(){setBreaks(breakModes[(breakModes.indexOf(breaks)+1)%3])})};
function toggleToc(force){b.classList.toggle("toc-open",force)}
d.getElementById("toc-toggle").onclick=function(e){e.stopPropagation();toggleToc()};
d.getElementById("toc").addEventListener("click",function(e){if(e.target.tagName==="A")toggleToc(false)});
d.querySelector("main").addEventListener("click",function(e){toggleToc(false);
 if(b.classList.contains("layout-reveal")){var p=e.target.closest(".pair");if(p&&!e.target.closest("a"))p.classList.toggle("shown")}});
var chapters=[].slice.call(d.querySelectorAll(".chapter")),links=[].slice.call(d.querySelectorAll("#toc a"));
function currentChapter(){var y=scrollY+90,c=0;for(var i=0;i<chapters.length;i++){if(chapters[i].offsetTop<=y)c=i}return c}
// Long books lay out off-screen blocks only when needed, so a jump can land
// short while the blocks it passes take their real height: settle repeats it
// for a few frames until the target holds still.
function settle(el,opts){var n=0,last=null,still=0;(function step(){var t=Math.round(el.getBoundingClientRect().top);if(t===last)still++;else{still=0;el.scrollIntoView(opts);last=Math.round(el.getBoundingClientRect().top)}if(still<4&&n++<40)requestAnimationFrame(step)})()}
function go(i){if(chapters[i])settle(chapters[i])}
// Links inside the book jump without changing the address, so reopening the
// book goes back to where you were reading, not to the last chapter clicked.
function flash(t){t.classList.remove("flash");void t.offsetWidth;t.classList.add("flash")}
d.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest('a[href^="#"]');if(!a||a.classList.contains("fnref")||e.defaultPrevented)return;
 var id=a.getAttribute("href").slice(1);try{id=decodeURIComponent(id)}catch(x){}var t=d.getElementById(id);if(!t)return;e.preventDefault();settle(t);flash(t)});
if(location.hash){var hashTarget=d.getElementById(location.hash.slice(1));if(hashTarget)setTimeout(function(){settle(hashTarget)},0)}
d.getElementById("prev-ch").onclick=function(){go(currentChapter()-1)};d.getElementById("next-ch").onclick=function(){go(currentChapter()+1)};
var bar=d.querySelector("#progress div"),ticking=false,posTimer=null;pairs=[].slice.call(d.querySelectorAll(".pair"));

function onScroll(){ticking=false;var h=root.scrollHeight-innerHeight;bar.style.width=(h>0?100*scrollY/h:0)+"%";
 var c=currentChapter();links.forEach(function(a,i){a.classList.toggle("here",i===c)});
 clearTimeout(posTimer);posTimer=setTimeout(function(){var best=topPair();if(best)store.set("pos",best.id)},250);
 if(bookId)store.set("where",JSON.stringify({chapter:links[c]?links[c].textContent:"",percent:h>0?Math.round(100*scrollY/h):0}))}
addEventListener("scroll",function(){if(!ticking){ticking=true;requestAnimationFrame(onScroll)}},{passive:true});
var saved=store.get("pos");if(saved&&!location.hash){var el=d.getElementById(saved);if(el)setTimeout(function(){settle(el)},0)}
var input=d.getElementById("search"),count=d.getElementById("search-count"),marks=[],cur=-1,timer;
function clearMarks(){marks.forEach(function(m){var t=d.createTextNode(m.textContent);m.parentNode.replaceChild(t,m);t.parentNode.normalize()});marks=[];cur=-1;count.textContent=""}
function search(q){clearMarks();if(q.length<2)return;var needle=q.toLowerCase();
 d.querySelectorAll(".src,.tgt,.solo").forEach(function(box){var w=d.createTreeWalker(box,NodeFilter.SHOW_TEXT),nodes=[],n;while(n=w.nextNode())nodes.push(n);
  nodes.forEach(function(node){var text=node.nodeValue,low=text.toLowerCase(),i=low.indexOf(needle);if(i<0)return;var frag=d.createDocumentFragment(),last=0;
   while(i>=0){frag.appendChild(d.createTextNode(text.slice(last,i)));var m=d.createElement("mark");m.textContent=text.slice(i,i+q.length);frag.appendChild(m);marks.push(m);last=i+q.length;i=low.indexOf(needle,last)}
   frag.appendChild(d.createTextNode(text.slice(last)));node.parentNode.replaceChild(frag,node)})});
 count.textContent=marks.length?"0/"+marks.length:"none";if(marks.length)step(1)}
function step(dir){if(!marks.length)return;if(marks[cur])marks[cur].classList.remove("cur");cur=(cur+dir+marks.length)%marks.length;var m=marks[cur];m.classList.add("cur");
 var p=m.closest(".pair");if(p&&b.classList.contains("layout-reveal"))p.classList.add("shown");settle(m,{block:"center"});count.textContent=(cur+1)+"/"+marks.length}
input.addEventListener("input",function(){clearTimeout(timer);timer=setTimeout(function(){search(input.value.trim())},250)});
input.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();step(e.shiftKey?-1:1)}if(e.key==="Escape"){input.value="";clearMarks();input.blur()}});
d.addEventListener("keydown",function(e){if(e.target===input||e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.key==="ArrowRight"){go(currentChapter()+1)}else if(e.key==="ArrowLeft"){go(currentChapter()-1)}
 else if(e.key==="t"||e.key==="T"){toggleToc()}else if(e.key==="r"||e.key==="R"){setLayout(b.classList.contains("layout-reveal")?"side":"reveal")}else if(e.key==="p"||e.key==="P"){d.getElementById("breaks").click()}else if(e.key==="+"||e.key==="="){setFs(ts.fs+1)}else if(e.key==="-"){setFs(ts.fs-1)}
 else if(e.key==="/"){e.preventDefault();input.focus()}else if(e.key==="Escape"){toggleToc(false)}});
var pop=null;function closePop(){if(pop){pop.remove();pop=null}}
function openPop(a){closePop();var t=d.getElementById(a.getAttribute("href").slice(1));if(!t)return;
 pop=d.createElement("div");pop.id="fnpop";pop.setAttribute("role","dialog");pop.setAttribute("aria-label","Note");pop.setAttribute("data-for",a.id);
 var c=t.cloneNode(true);c.removeAttribute("id");c.removeAttribute("class");c.querySelectorAll("[id]").forEach(function(x){x.removeAttribute("id")});c.querySelectorAll(".fnback").forEach(function(x){x.remove()});
 pop.appendChild(c);var go=d.createElement("a");go.className="go";go.href="#"+t.id;go.textContent="Go to the note";go.onclick=closePop;pop.appendChild(go);b.appendChild(pop);
 var r=a.getBoundingClientRect(),w=pop.offsetWidth;pop.style.left=Math.max(scrollX+8,Math.min(r.left+scrollX-24,scrollX+innerWidth-w-8))+"px";
 var below=r.bottom+scrollY+6,h=pop.offsetHeight;pop.style.top=(r.bottom+h+12>innerHeight&&r.top>h+70?r.top+scrollY-h-6:below)+"px";go.focus({preventScroll:true})}
d.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a.fnref");
 if(a){e.preventDefault();e.stopPropagation();if(pop&&pop.getAttribute("data-for")===a.id){closePop()}else{openPop(a)}return}
 if(pop&&!e.target.closest("#fnpop"))closePop()},true);
d.addEventListener("keydown",function(e){if(e.key==="Escape"&&pop){closePop();e.stopPropagation()}},true);
onScroll();
})();
${LOOKUP_SCRIPT}`;
