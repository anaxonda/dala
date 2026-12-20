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
.banner{display:block;text-align:center;padding:10px 16px;margin:0 0 28px;background:var(--panel);color:var(--accent);border:1px solid var(--line);border-radius:10px;text-decoration:none;font-family:system-ui,sans-serif;font-size:15px}
.banner:hover{text-decoration:underline}
.bar #close-reader{background:#116451;color:white;border-color:transparent;font-weight:600;white-space:nowrap}
.bar button:focus-visible,.book-details a:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.titlepage{padding:2em 0 1.5em;overflow-wrap:anywhere}
.book-details{font:15px/1.5 system-ui,sans-serif;color:var(--muted);max-width:36rem;margin:1em auto 0}
.book-details p{margin:.4em 0}
.book-details nav{margin:1.6em auto 0;text-align:left}
.book-details h2{font:600 1em system-ui,sans-serif;color:var(--text)}
.book-details ol{list-style:none;padding:0;margin:0}
.book-details li{border-top:1px solid var(--line)}
.book-details .d1{padding-left:1.25em}
.book-details li a{display:block;padding:.6em 0;text-decoration:none}
.book-details a{color:var(--accent)}
.src .thread-link,.solo .thread-link{font:18px system-ui,sans-serif;display:inline-block;text-align:center;min-width:2em;padding:.3em;border:1px solid var(--line);border-radius:6px;margin-left:.35em}
html[data-plain] .chapter .pair[style]{padding-left:calc(var(--depth,0) * min(1.2em,3vw));border-left:2px solid var(--line)}
.pair:has(.thread-link){border-top:1px solid var(--line);margin-top:1.2em;padding-top:.7em}
.book-details a:hover{text-decoration:underline}
body.paged .book-details{overflow:auto}
@media(max-width:540px){.titlepage h1{font-size:1.6em}.bar #search{min-width:0;flex-basis:5em}.bar #search-count:empty{display:none}}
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
/* Pages: one page of the book at a time (body.paged), laid out by the script */
.seg button[data-layout=facing]{display:none}body.paged .seg button[data-layout=facing]{display:block}body:not(.paged) .seg button[data-layout=reveal]{border-radius:0 8px 8px 0}
#pgstat{display:none}
@media (max-width:760px){body.paged .seg button[data-layout=facing]{display:none}body.paged .seg button[data-layout=reveal]{border-radius:0 8px 8px 0}}
@media screen{
 body.paged{overflow:hidden}
 body.paged main{padding-top:20px;padding-bottom:0;height:var(--mainh);overflow:hidden}
 body.paged main>:not(.pgnow){display:none}
 body.paged .pgnow .blk{display:contents}
 body.paged .chapter.pgnow{padding-top:0}
 body.paged .chapter.pgnow:not(.measuring){height:var(--pageh);overflow:hidden}
 body.paged main{position:relative}#pgmeasure{position:absolute;left:0;right:0;top:0;visibility:hidden;pointer-events:none;padding-left:inherit;padding-right:inherit}
 body.paged .pgnow:not(.measuring)>:not(.pg):not(.blk),body.paged .pgnow:not(.measuring) .blk>:not(.pg){display:none!important}
 body.paged .pgnow:not(.measuring) .pg0{margin-top:0!important}
 body.paged .pgnow:not(.measuring) .pg0.pgtop,body.paged .pgnow:not(.measuring) .pgtop{margin-top:calc(-1*var(--off))!important}
 body.paged .pgnow:not(.measuring) .pgbot{max-height:var(--cut);overflow:hidden}
 body.paged .pgnow:not(.measuring) .pghide{display:none!important}
 body.paged .titlepage.pgnow{height:var(--pageh);margin:0;border:0;padding:0;display:flex;flex-direction:column;justify-content:center}
 body.paged .img img{max-height:calc(var(--pageh) - 3em)}
 body.paged.layout-facing .chapter.pgnow{display:flex;flex-direction:column;flex-wrap:nowrap;align-content:flex-start}
 body.paged.layout-facing .chapter.pgnow:not(.measuring){flex-wrap:wrap}
 body.paged.layout-facing .pgnow .pair{display:contents}
 body.paged.layout-facing .pgnow .blk>*,body.paged.layout-facing .pgnow>:not(.blk),body.paged.layout-facing .pgnow .src,body.paged.layout-facing .pgnow .tgt{order:1;flex:none;width:calc(50% - 2.2*var(--fs));max-width:none;margin-left:0;margin-right:0}
 body.paged.layout-facing .pgnow .tgt{order:3;font-style:normal;color:var(--text)}
 body.paged.layout-facing .pgnow .tgt.none{display:none}
 body.paged.layout-facing .chapter.pgnow::before{content:"";order:2;flex:0 0 100%;width:calc(4.4*var(--fs));background:linear-gradient(to right,transparent calc(50% - .5px),var(--line) calc(50% - .5px),var(--line) calc(50% + .5px),transparent calc(50% + .5px))}
 body.paged #pgstat{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:15;align-items:center;justify-content:center;gap:10px;padding:4px 12px calc(4px + env(safe-area-inset-bottom));background:var(--bg);font:12px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--muted)}
 #pgstat span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
 #pgstat button{background:transparent;border:0;color:var(--muted);font-size:18px;line-height:1;padding:2px 10px;cursor:pointer;border-radius:6px}#pgstat button:hover{background:var(--hover);color:var(--text)}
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
// Facing pages (original left, translation right) exist only in pages mode
// and on wide screens; elsewhere they fall back to side by side or alternating.
var layoutPref="side",pgOn=false;
var seg=d.querySelector(".seg");if(seg&&!seg.querySelector("[data-layout=facing]")){var fb=d.createElement("button");fb.dataset.layout="facing";fb.title="Facing pages: original left, translation right";fb.textContent="Facing";seg.appendChild(fb)}
function effLayout(n){if(["side","alt","reveal","facing"].indexOf(n)<0)n="side";return n==="facing"&&(!pgOn||innerWidth<760)?(innerWidth<760?"alt":"side"):n}
function applyLayout(eff){b.classList.remove("layout-side","layout-alt","layout-reveal","layout-facing");b.classList.add("layout-"+eff);
 d.querySelectorAll(".seg button").forEach(function(x){x.classList.toggle("on",x.dataset.layout===eff)})}
function setLayout(name){layoutPref=name;store.set("layout",name);var eff=effLayout(name);if(pgOn){applyLayout(eff);pgRelayout();return}
 var a=topPair(),r,ratio=0;if(a){r=a.getBoundingClientRect();ratio=r.height>0?Math.min(1,Math.max(0,(90-r.top)/r.height)):0}
 applyLayout(eff);hold(a,function(r2){return 90-ratio*r2.height})}
setLayout(store.get("layout")||(innerWidth<760?"alt":"side"));
d.querySelectorAll(".seg button").forEach(function(x){x.onclick=function(){setLayout(x.dataset.layout)}});
// Text settings: size, font, line spacing, width and theme, in one panel.
// Older files had separate A−, A+ and theme buttons; they're swapped for it.
var TEXT={font:{serif:'"Iowan Old Style","Palatino Linotype",Palatino,Georgia,"Noto Serif","Liberation Serif","DejaVu Serif",serif',classic:'Georgia,"Times New Roman",Times,"Liberation Serif",serif',sans:'system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif'},
 lh:{tight:"1.4",normal:"1.6",loose:"1.85"},width:{narrow:["36em","960px"],normal:["44em","1180px"],wide:["58em","1560px"]},theme:["auto","dark","light","sepia"]};
var NAMES={serif:"Book",classic:"Classic",sans:"Sans",tight:"Tight",normal:"Normal",loose:"Loose",narrow:"Narrow",wide:"Wide",auto:"Auto",dark:"Dark",light:"Light",sepia:"Sepia"};
var ts={fs:Number(store.get("fs"))||20,font:store.get("font")||"serif",lh:store.get("lh")||"normal",width:store.get("width")||"normal",theme:store.get("theme")||"auto"};
function keepPlace(fn){if(pgOn){fn();pgRelayout();return}var a=topPair(),top=a?a.getBoundingClientRect().top:0;fn();hold(a,function(){return top})}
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
  '<div class="row"><span>Reading</span><div class="opts"><button data-pg="0" title="Scroll through the book (G)">Scroll</button><button data-pg="1" title="A page at a time: tap or click the sides, arrow keys, swipe (G)">Pages</button></div></div>'+
  row("Font","font",["serif","classic","sans"])+row("Spacing","lh",["tight","normal","loose"])+row("Width","width",["narrow","normal","wide"])+row("Theme","theme",TEXT.theme);
 b.appendChild(panel);
 panel.addEventListener("click",function(e){var x=e.target.closest("button");if(!x)return;e.stopPropagation();
  if(x.dataset.pg){if((x.dataset.pg==="1")!==pgOn)pgToggle()}else if(x.dataset.fs){setFs(ts.fs+Number(x.dataset.fs))}else if(x.dataset.k){var k=x.dataset.k,v=x.dataset.v;keepPlace(function(){ts[k]=v;applyText()})}});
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
 if(b.classList.contains("layout-reveal")){var p=e.target.closest(".pair");if(p&&!e.target.closest("a")&&!(pgOn&&pgZone(e))){p.classList.toggle("shown");if(pgOn){pgDirty(p);pgGoto(p)}}}});
var chapters=[].slice.call(d.querySelectorAll(".chapter")),links=[].slice.call(d.querySelectorAll("#toc a"));
function currentChapter(){if(pgOn)return Math.max(0,pgSec-pgFront);var y=scrollY+90,c=0;for(var i=0;i<chapters.length;i++){if(chapters[i].offsetTop<=y)c=i}return c}
// Long books lay out off-screen blocks only when needed, so a jump can land
// short while the blocks it passes take their real height: settle repeats it
// for a few frames until the target holds still.
function settle(el,opts){var n=0,last=null,still=0;(function step(){var t=Math.round(el.getBoundingClientRect().top);if(t===last)still++;else{still=0;el.scrollIntoView(opts);last=Math.round(el.getBoundingClientRect().top)}if(still<4&&n++<40)requestAnimationFrame(step)})()}
function go(i){if(chapters[i]){if(pgOn)pgGoto(chapters[i]);else settle(chapters[i])}}
function reveal(t,opts){if(pgOn)pgGoto(t);else settle(t,opts)}
// Links inside the book jump without changing the address, so reopening the
// book goes back to where you were reading, not to the last chapter clicked.
function flash(t){t.classList.remove("flash");void t.offsetWidth;t.classList.add("flash")}
d.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest('a[href^="#"]');if(!a||a.classList.contains("fnref")||e.defaultPrevented)return;
 var id=a.getAttribute("href").slice(1);try{id=decodeURIComponent(id)}catch(x){}var t=d.getElementById(id);if(!t)return;e.preventDefault();reveal(t);flash(t)});
var hashTarget=location.hash&&d.getElementById(location.hash.slice(1)),pgWant=store.get("paged")==="1";
if(hashTarget&&!pgWant)setTimeout(function(){settle(hashTarget)},0);
d.getElementById("prev-ch").onclick=function(){go(currentChapter()-1)};d.getElementById("next-ch").onclick=function(){go(currentChapter()+1)};
var bar=d.querySelector("#progress div"),ticking=false,posTimer=null;pairs=[].slice.call(d.querySelectorAll(".pair"));

function onScroll(){ticking=false;if(pgOn)return;var h=root.scrollHeight-innerHeight;bar.style.width=(h>0?100*scrollY/h:0)+"%";
 var c=currentChapter();links.forEach(function(a,i){a.classList.toggle("here",i===c)});
 clearTimeout(posTimer);posTimer=setTimeout(function(){var best=topPair();if(best)store.set("pos",best.id)},250);
 if(bookId)store.set("where",JSON.stringify({chapter:links[c]?links[c].textContent:"",percent:h>0?Math.round(100*scrollY/h):0}))}
addEventListener("scroll",function(){if(!ticking){ticking=true;requestAnimationFrame(onScroll)}},{passive:true});
var saved=store.get("pos"),savedEl=saved&&d.getElementById(saved);if(savedEl&&!hashTarget&&!pgWant)setTimeout(function(){settle(savedEl)},0);
var input=d.getElementById("search"),count=d.getElementById("search-count"),marks=[],cur=-1,timer;
function clearMarks(){marks.forEach(function(m){var t=d.createTextNode(m.textContent);m.parentNode.replaceChild(t,m);t.parentNode.normalize()});marks=[];cur=-1;count.textContent=""}
function search(q){clearMarks();if(q.length<2)return;var needle=q.toLowerCase();
 d.querySelectorAll(".src,.tgt,.solo").forEach(function(box){var w=d.createTreeWalker(box,NodeFilter.SHOW_TEXT),nodes=[],n;while(n=w.nextNode())nodes.push(n);
  nodes.forEach(function(node){var text=node.nodeValue,low=text.toLowerCase(),i=low.indexOf(needle);if(i<0)return;var frag=d.createDocumentFragment(),last=0;
   while(i>=0){frag.appendChild(d.createTextNode(text.slice(last,i)));var m=d.createElement("mark");m.textContent=text.slice(i,i+q.length);frag.appendChild(m);marks.push(m);last=i+q.length;i=low.indexOf(needle,last)}
   frag.appendChild(d.createTextNode(text.slice(last)));node.parentNode.replaceChild(frag,node)})});
 count.textContent=marks.length?"0/"+marks.length:"none";if(marks.length)step(1)}
function step(dir){if(!marks.length)return;if(marks[cur])marks[cur].classList.remove("cur");cur=(cur+dir+marks.length)%marks.length;var m=marks[cur];m.classList.add("cur");
 var p=m.closest(".pair");if(p&&b.classList.contains("layout-reveal")&&!p.classList.contains("shown")){p.classList.add("shown");pgDirty(p)}reveal(m,{block:"center"});count.textContent=(cur+1)+"/"+marks.length}
input.addEventListener("input",function(){clearTimeout(timer);timer=setTimeout(function(){search(input.value.trim())},250)});
input.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();step(e.shiftKey?-1:1)}if(e.key==="Escape"){input.value="";clearMarks();input.blur()}});
d.addEventListener("keydown",function(e){if(e.target===input||e.ctrlKey||e.metaKey||e.altKey)return;
 var onBtn=e.target.closest&&e.target.closest("button,a,select");
 if(pgOn&&(e.key==="ArrowRight"||e.key==="PageDown"||(e.key===" "&&!e.shiftKey&&!onBtn))){e.preventDefault();pgTurn(1)}else if(pgOn&&(e.key==="ArrowLeft"||e.key==="PageUp"||(e.key===" "&&e.shiftKey&&!onBtn))){e.preventDefault();pgTurn(-1)}
 else if(pgOn&&(e.key==="Home"||e.key==="End")){e.preventDefault();pgEdge(e.key==="End")}
 else if(e.key==="ArrowRight"){go(currentChapter()+1)}else if(e.key==="ArrowLeft"){go(currentChapter()-1)}
 else if(e.key==="g"||e.key==="G"){pgToggle()}
 else if(e.key==="t"||e.key==="T"){toggleToc()}else if(e.key==="r"||e.key==="R"){setLayout(b.classList.contains("layout-reveal")?"side":"reveal")}else if(e.key==="p"||e.key==="P"){d.getElementById("breaks").click()}else if(e.key==="+"||e.key==="="){setFs(ts.fs+1)}else if(e.key==="-"){setFs(ts.fs-1)}
 else if(e.key==="/"){e.preventDefault();input.focus()}else if(e.key==="Escape"){toggleToc(false)}});
// ---- Pages: the book a page at a time. Each section (the title page, then
// each chapter) is cut into pages of whole paragraphs, measured lazily, a
// window of paragraphs at a time, from the start of the section: a page holds
// paragraphs while they fit, and a paragraph taller than a page continues on
// the next, cut between lines. Only the current page's paragraphs are shown.
// The place is always a paragraph (pgAnchor); the pages around it are worked
// out again when the text, layout or window changes.
var pgSecs=[],pgItems=[],pgStarts=[],pgTotal=0,pgFront=0,pgCache={},pgSig="",pgSec=0,pgPage=0,pgAnchor=null,pgAnchorY=0,pgH=0,pgCur=null,pgShown=[],pgClipped=[],pgStat=null,pgTimer=null,pgRz=null,pgImgTimer=null;
function pgSetup(){if(pgSecs.length)return;var tp=d.querySelector("main>.titlepage");if(tp){pgSecs.push(tp);pgFront=1}chapters.forEach(function(c){pgSecs.push(c)});
 pgSecs.forEach(function(sec,i){var it=[];if(sec.classList.contains("chapter")){[].forEach.call(sec.children,function(x){if(x.classList.contains("blk"))it.push.apply(it,x.children);else it.push(x)})}else it.push(sec);pgItems[i]=it;pgStarts[i]=pgTotal;pgTotal+=it.length})}
function pgFacing(){return b.classList.contains("layout-facing")}
// Long chapters are cut in stretches of SEG paragraphs, each paged on its own
// (a page never runs across), so a place deep in one is found quickly.
var SEG=150,pgG=0;
function pgNseg(i){return Math.max(1,Math.ceil(pgItems[i].length/SEG))}
function pgSeg(i,g){var st=pgCache[i]||(pgCache[i]=[]);return st[g]||(st[g]={pages:[],s:g*SEG,o:0,oL:0,oR:0,done:false,w:80,end:Math.min(pgItems[i].length,(g+1)*SEG)})}
function pgDone(i){for(var g=0;g<pgNseg(i);g++)if(!pgSeg(i,g).done)return false;return true}
function pgDirty(el){if(!pgOn)return;var at=pgLocate(el);if(at)delete pgCache[at.i]}
function pgHeading(x){return x.classList.contains("heading")||/^H[1-6]$/.test(x.tagName)}
function pgSplits(x){return !pgHeading(x)&&!x.classList.contains("img")&&!x.querySelector("img")}
// A paragraph's lines, as its distances from its top; and the lowest place
// above lim, below off, that cuts through no line (-1 if there is none).
function pgCut(el,lim,off){var top=el.getBoundingClientRect().top,w=d.createTreeWalker(el,NodeFilter.SHOW_TEXT),t,r=d.createRange(),lines=[],cut=lim,moved=true;
 while(t=w.nextNode()){if(!t.nodeValue.trim())continue;r.selectNodeContents(t);var cr=r.getClientRects();for(var q=0;q<cr.length;q++)if(cr[q].height>0)lines.push([cr[q].top-top,cr[q].bottom-top])}
 while(moved){moved=false;for(var k=0;k<lines.length;k++){var l=lines[k];if(l[0]<cut&&l[1]>cut){cut=l[0];moved=true}}}
 return cut>off+1?cut:-1}
function pgBox(x){if(!x)return null;var c=getComputedStyle(x);return {el:x,h:x.getBoundingClientRect().height,mt:parseFloat(c.marginTop)||0,mb:parseFloat(c.marginBottom)||0}}
// Pages from the measured paragraphs of a window (a..z) of section i, going
// on from where the last window stopped. A page is {s,e,o,c}: paragraphs s
// to e, the first from o pixels down, the last cut at c (null: all of it).
// Facing pages keep the original's and the translation's offsets and cuts
// apart (oL,oR,cL,cR; -1: nothing of it here), so a spread always holds the
// same paragraphs.
function pgWindow(i,g){var st=pgSeg(i,g),sec=pgSecs[i],items=pgItems[i],n=st.end;if(st.done)return;
 if(!sec.classList.contains("chapter")||!n){st.pages=[{s:0,e:n?0:-1,o:0,c:null}];st.done=true;return}
 var a=st.s,z=Math.min(n,a+st.w),facing=pgFacing(),H=pgH-1,minPx=2*ts.fs*Number(TEXT.lh[ts.lh]||1.6),k,top=[],bot=[],P=[],x,pages=st.pages,s=a,before=pages.length;
 // copies of the window's paragraphs are measured in a hidden box, so the page on screen is left alone
 var box=d.createElement("div"),inner=d.createElement("div"),cl=[];box.className="chapter pgnow measuring";box.id="pgmeasure";box.setAttribute("aria-hidden","true");inner.className="blk";box.appendChild(inner);
 for(k=a;k<z;k++){x=items[k].cloneNode(true);x.removeAttribute("id");x.querySelectorAll("img").forEach(function(m,mi){var o=items[k].querySelectorAll("img")[mi];if(o.loading==="lazy")o.loading="eager";m.loading="eager";if(o.naturalWidth){m.width=o.naturalWidth;m.height=o.naturalHeight}});inner.appendChild(x);cl.push(x)}
 d.querySelector("main").appendChild(box);
 for(k=a;k<z;k++){x=cl[k-a];if(facing){var pr=x.classList.contains("pair"),rt=pr?x.children[1]:null;P.push({L:pgBox(pr?x.children[0]:x),R:rt&&!rt.classList.contains("none")?pgBox(rt):null})}else{var q=x.getBoundingClientRect();top.push(q.top);bot.push(q.bottom)}}
 if(!facing){var o=st.o;
  while(s<z){var j=s-a,Y=top[j]+o+H,e=s,c;
   if(bot[j]>Y){c=pgCut(cl[j],o+H,o);if(c<0)c=o+H;pages.push({s:s,e:s,o:o,c:c});o=c;continue}
   while(e+1<z&&bot[e+1-a]<=Y)e++;
   if(e+1>=z&&z<n)break;
   k=e+1;if(k<n&&top[k-a]<Y-minPx&&pgSplits(items[k])){c=pgCut(cl[k-a],Y-top[k-a],0);if(c>=minPx){pages.push({s:s,e:k,o:o,c:c});s=k;o=c;continue}}
   if(k<n&&e>s&&pgHeading(items[e]))e--;
   pages.push({s:s,e:e,o:o,c:null});s=e+1;o=0}
  st.o=o}
 else{var oL=st.oL,oR=st.oR,stop=false;
  // a side's height on the page: the first paragraph from its offset, without its top margin
  var need=function(b2,f,off){return !b2?0:f?(off>=b2.h-.5?0:b2.h-off+b2.mb):b2.mt+b2.h+b2.mb};
  var cutOf=function(b2,f,off,room){if(!b2)return null;var full=f?(off>=b2.h-.5?0:b2.h-off+b2.mb):b2.mt+b2.h+b2.mb;if(full<=room)return null;var off2=f?off:0;return pgCut(b2.el,off2+room-(f?0:b2.mt)-b2.mb,off2)};
  while(s<z&&!stop){var uL=0,uR=0,page=null,f0=P[s-a],rec={s:s,oL:oL>=f0.L.h-.5?-1:oL,oR:!f0.R||oR>=f0.R.h-.5?-1:oR,cL:null,cR:null};k=s;
   for(;;){if(k>=z){if(z<n)stop=true;break}var f=k===s,pk=P[k-a],nl=need(pk.L,f,f?oL:0),nr=need(pk.R,f,f?oR:0);
    if(uL+nl<=H&&uR+nr<=H){uL+=nl;uR+=nr;k++;continue}
    if(!f&&!pgSplits(items[k]))break;
    var cl=cutOf(pk.L,f,f?oL:0,H-uL),cr=cutOf(pk.R,f,f?oR:0,H-uR);
    if(!f&&(cl===-1||cr===-1||(cl!==null&&cl<minPx)||(cr!==null&&cr<minPx)))break;
    if(f){if(cl===-1)cl=oL+H;if(cr===-1)cr=oR+H}
    rec.e=k;rec.cL=cl;rec.cR=cr;page=rec;s=k;oL=cl===null?pk.L.h:cl;oR=cr===null?(pk.R?pk.R.h:0):cr;break}
   if(stop)break;
   if(!page){var e2=k-1;if(k<n&&e2>s&&pgHeading(items[e2]))e2--;rec.e=e2;page=rec;s=e2+1;oL=oR=0}
   pages.push(page)}
  st.oL=oL;st.oR=oR}
 st.w=pages.length===before?st.w*2:80;st.s=s;st.done=s>=n;box.remove()}
function pgEnsure(i,k){var g=Math.min(pgNseg(i)-1,Math.floor(k/SEG)),st=pgSeg(i,g);while(!st.done&&(!st.pages.length||st.pages[st.pages.length-1].e<k))pgWindow(i,g);return g}
function pgCount(i,g,c){var st=pgSeg(i,g);while(!st.done&&st.pages.length<c)pgWindow(i,g);return st}
function pgFinish(i,g){var st=pgSeg(i,g);while(!st.done)pgWindow(i,g);return st}
function pgFind(pages,k){var lo=0,hi=pages.length-1,best=hi;while(lo<=hi){var mid=(lo+hi)>>1;if(pages[mid].e>=k){best=mid;hi=mid-1}else lo=mid+1}return Math.max(0,best)}
function pgLocate(el){if(!el||!el.closest)return null;var sec=el.closest(".chapter,main>.titlepage"),i=pgSecs.indexOf(sec);if(i<0)return null;
 if(el===sec||!sec.classList.contains("chapter"))return {i:i,k:0,item:sec};var x=el;while(x.parentNode!==sec&&!x.parentNode.classList.contains("blk"))x=x.parentNode;return {i:i,k:Math.max(0,pgItems[i].indexOf(x)),item:x}}
function pgMark(el,cls,v){if(!el)return;pgClipped.push(el);el.classList.add(cls);if(v!=null)el.style.setProperty(cls==="pgtop"?"--off":"--cut",v+"px")}
function pgRender(){var sec=pgSecs[pgSec],pg=pgSeg(pgSec,pgG).pages[pgPage],items=pgItems[pgSec],k;
 pgShown.forEach(function(x){x.classList.remove("pg","pg0")});pgClipped.forEach(function(x){x.classList.remove("pgtop","pgbot","pghide");x.style.removeProperty("--off");x.style.removeProperty("--cut")});pgShown=[];pgClipped=[];
 if(pgCur!==sec){if(pgCur)pgCur.classList.remove("pgnow");sec.classList.add("pgnow");pgCur=sec}
 if(pg&&items[pg.s]){for(k=pg.s;k<=pg.e;k++){items[k].classList.add("pg");pgShown.push(items[k])}var first=items[pg.s],last=items[pg.e];first.classList.add("pg0");
  if(pg.oL===undefined){if(pg.o>0)pgMark(first,"pgtop",pg.o);if(pg.c!=null)pgMark(last,"pgbot",pg.c)}
  else{var two=function(x,side){return x.classList.contains("pair")?x.children[side]:side?null:x};
   [["oL","cL",0],["oR","cR",1]].forEach(function(q){var f=two(first,q[2]),l=two(last,q[2]);if(pg[q[0]]<0)pgMark(f,"pghide");else if(pg[q[0]]>0)pgMark(f,"pgtop",pg[q[0]]);if(pg[q[1]]!=null)pgMark(l,"pgbot",pg[q[1]])})}}
 pgStatus();pgLater()}
// the rest of a long chapter is measured after the page is shown, for its page count
// in idle moments: the rest of this chapter, for its page count, then the start of the next and the end of the previous
function pgMore(){if(!pgOn)return;var todo=[],g;for(g=0;g<pgNseg(pgSec);g++)todo.push([pgSec,g]);if(pgSecs[pgSec+1])todo.push([pgSec+1,0]);if(pgSec>0)todo.push([pgSec-1,pgNseg(pgSec-1)-1]);
 var t=todo.filter(function(q){return !pgSeg(q[0],q[1]).done})[0];if(!t)return;pgWindow(t[0],t[1]);if(t[0]===pgSec)pgStatus();pgLater()}
function pgLater(){clearTimeout(pgTimer);pgTimer=setTimeout(pgMore,30)}
function pgStatus(){var sec=pgSecs[pgSec],pg=pgSeg(pgSec,pgG).pages[pgPage],c=pgSec-pgFront,first=pg&&pgItems[pgSec][pg.s],before=0,all=0,known=true,g;
 for(g=0;g<pgNseg(pgSec);g++){var sg=pgSeg(pgSec,g);if(!sg.done)known=false;if(g<pgG)before+=sg.pages.length;all+=sg.pages.length}
 var num=known||pgDone0(pgSec,pgG)?before+pgPage+1:0;
 var name=sec.classList.contains("chapter")?(sec.getAttribute("data-title")||(links[c]&&links[c].textContent)||""):d.title;
 pgStat.firstChild.nextSibling.textContent=(name?name+" · ":"")+"page "+(num||"…")+(known?" of "+all:"");
 var pct=pgTotal>1?(pgStarts[pgSec]+(pg?pg.s:0))/(pgTotal-1):0;bar.style.width=(100*pct)+"%";links.forEach(function(a,i){a.classList.toggle("here",i===c)});
 store.set("pos",first&&first.id&&sec.classList.contains("chapter")?first.id:"");store.set("pgy",String(Math.round(pgAnchorY)));if(bookId)store.set("where",JSON.stringify({chapter:links[c]?links[c].textContent:"",percent:Math.round(100*pct)}))}
function pgDone0(i,g){for(var q=0;q<g;q++)if(!pgSeg(i,q).done)return false;return true}
function pgGoto(el,y0){if(!pgOn)return;var at=pgLocate(el)||{i:0,k:0,item:pgSecs[0]};pgSec=at.i;pgG=pgEnsure(at.i,at.k);var st=pgSeg(at.i,pgG);pgPage=pgFind(st.pages,at.k);pgAnchor=at.item;pgAnchorY=y0>0&&el===at.item?y0:0;pgRender();
 // a place inside a paragraph cut across pages: the page with that part of it
 var pg=st.pages[pgPage],given=el===at.item&&y0>0;if(!pg||!(given||el!==at.item&&at.item.contains(el))||!(pg.e>at.k||pg.c!=null||pg.cL!=null||pg.cR!=null))return;
 var facing=pg.oL!==undefined,inR=facing&&at.item.classList.contains("pair")&&at.item.children[1].contains(el),piece=facing&&at.item.classList.contains("pair")?at.item.children[inR?1:0]:at.item,
  y=given?y0:el.getBoundingClientRect().top-piece.getBoundingClientRect().top+(piece.classList.contains("pgtop")?parseFloat(piece.style.getPropertyValue("--off"))||0:0);
 for(var p=pgPage;p<st.pages.length&&st.pages[p].s<=at.k;p++){var q=st.pages[p],o=q.s===at.k?(facing?q[inR?"oR":"oL"]:q.o):0,c=q.e===at.k?(facing?q[inR?"cR":"cL"]:q.c):null;
  if(o>=0&&y>=o-1&&(c==null||y<c)){if(p!==pgPage){pgPage=p;pgRender()}break}}}
function pgTurn(dir){if(!pgOn)return;var p=pgPage+dir,st=dir>0?pgCount(pgSec,pgG,p+1):pgSeg(pgSec,pgG);
 if(p>=0&&p<st.pages.length)pgPage=p;
 else if(dir>0){if(pgG+1<pgNseg(pgSec))pgG++;else{if(pgSec+1>=pgSecs.length)return;pgSec++;pgG=0}pgCount(pgSec,pgG,1);pgPage=0}
 else{if(pgG>0)pgG--;else{if(pgSec<=0)return;pgSec--;pgG=pgNseg(pgSec)-1}pgPage=pgFinish(pgSec,pgG).pages.length-1}
 pgAt()}
function pgAt(){var pg=pgSeg(pgSec,pgG).pages[pgPage];pgAnchor=pg&&pgItems[pgSec][pg.s]||pgSecs[pgSec];pgAnchorY=pg?Math.max(0,pg.oL!==undefined?pg.oL:pg.o):0;pgRender()}
function pgEdge(end){pgG=end?pgNseg(pgSec)-1:0;pgPage=end?pgFinish(pgSec,pgG).pages.length-1:0;pgCount(pgSec,pgG,1);pgAt()}
function pgFrame(){var m=d.querySelector("main");if(scrollY)scrollTo(0,0);var top=m.getBoundingClientRect().top,mh=Math.max(160,Math.floor(innerHeight-top-pgStat.offsetHeight));
 root.style.setProperty("--mainh",mh+"px");pgH=Math.max(100,mh-(parseFloat(getComputedStyle(m).paddingTop)||0)-8);root.style.setProperty("--pageh",pgH+"px");
 return [b.className.replace(/\b(toc-open|define-on)\b/g,""),ts.fs,ts.font,ts.lh,ts.width,m.clientWidth,pgH].join()}
function pgRelayout(){if(!pgOn)return;var sig=pgFrame();if(sig!==pgSig){pgSig=sig;pgCache={}}pgGoto(pgAnchor,pgAnchorY)}
function pgSync(){if(panel)panel.querySelectorAll("button[data-pg]").forEach(function(x){x.classList.toggle("on",(x.dataset.pg==="1")===pgOn)})}
function pgEnter(el,y){pgSetup();if(!pgSecs.length)return;if(!pgStat){pgStat=d.createElement("div");pgStat.id="pgstat";pgStat.innerHTML='<button data-turn="-1" aria-label="Previous page" title="Previous page (←)">‹</button><span aria-live="polite"></span><button data-turn="1" aria-label="Next page" title="Next page (→)">›</button>';b.appendChild(pgStat);
  pgStat.addEventListener("click",function(e){var x=e.target.closest("button");if(x)pgTurn(Number(x.dataset.turn))})}
 pgOn=true;b.classList.add("paged");store.set("paged","1");pgAnchor=el||null;pgAnchorY=y||0;pgSig="";setLayout(layoutPref);pgSync()}
function pgLeave(){var el=pgAnchor;pgOn=false;clearTimeout(pgTimer);pgShown.concat(pgClipped).forEach(function(x){x.classList.remove("pg","pg0","pgtop","pgbot","pghide");x.style.removeProperty("--off");x.style.removeProperty("--cut")});pgShown=[];pgClipped=[];
 if(pgCur)pgCur.classList.remove("pgnow");pgCur=null;pgCache={};b.classList.remove("paged");store.set("paged","0");applyLayout(effLayout(layoutPref));pgSync();
 if(el&&el.classList.contains("titlepage"))el=null;if(el)settle(el);else scrollTo(0,0);onScroll()}
function pgToggle(){if(pgOn){pgLeave();return}var tp=d.querySelector("main>.titlepage"),bar2=d.querySelector(".bar");pgEnter(tp&&tp.getBoundingClientRect().bottom>(bar2?bar2.getBoundingClientRect().bottom:60)+40?tp:topPair())}
// Turning: the outer thirds of the page, or, while words open definitions or
// paragraphs reveal their translation on a tap, only a narrow strip at each edge.
var pgNoTurn=false;
function pgZone(e){var w=innerWidth,x=e.clientX,z=b.classList.contains("define-on")||b.classList.contains("layout-reveal")?Math.max(44,w*0.12):w/3;return x<z?-1:x>w-z?1:0}
d.addEventListener("pointerdown",function(e){pgNoTurn=Boolean(d.getElementById("fnpop")||d.getElementById("lk")||d.getElementById("lkset")||(panel&&!panel.hidden)||b.classList.contains("toc-open"))},true);
d.addEventListener("click",function(e){if(!pgOn||pgNoTurn||e.defaultPrevented||e.button)return;var t=e.target;if(!t.closest||!(t===b||t.closest("main"))||t.closest("a,button,input,select,label,video,audio"))return;
 var s=getSelection();if(s&&!s.isCollapsed&&String(s).trim())return;var z=pgZone(e);if(!z)return;e.stopImmediatePropagation();pgTurn(z)});
var tx=null;
d.addEventListener("touchstart",function(e){tx=pgOn&&e.touches.length===1&&!(e.target.closest&&e.target.closest(".bar,#toc,#fnpop,#lk,#lkset,#textset"))?{x:e.touches[0].clientX,y:e.touches[0].clientY,t:Date.now()}:null},{passive:true});
d.addEventListener("touchend",function(e){if(!tx||!pgOn)return;var c=e.changedTouches[0],dx=c.clientX-tx.x,dy=c.clientY-tx.y,dt=Date.now()-tx.t;tx=null;var s=getSelection();if(s&&!s.isCollapsed)return;
 if(Math.abs(dx)>50&&Math.abs(dx)>1.5*Math.abs(dy)&&dt<900){pgTurn(dx<0?1:-1);if(e.cancelable)e.preventDefault()}});
// a wheel or trackpad turns one page a gesture
var wheelAcc=0,wheelIdle=null,wheelLock=false;
d.addEventListener("wheel",function(e){if(!pgOn||(e.target.closest&&e.target.closest("#toc,#fnpop,#lk,#lkset,#textset")))return;clearTimeout(wheelIdle);wheelIdle=setTimeout(function(){wheelLock=false;wheelAcc=0},220);if(wheelLock)return;
 wheelAcc+=Math.abs(e.deltaY)>Math.abs(e.deltaX)?e.deltaY:e.deltaX;if(Math.abs(wheelAcc)>40){pgTurn(wheelAcc>0?1:-1);wheelLock=true;wheelAcc=0}},{passive:true});
addEventListener("resize",function(){if(!pgOn)return;clearTimeout(pgRz);pgRz=setTimeout(function(){setLayout(layoutPref)},120)});
// a picture that arrives late changes its chapter's pages
d.addEventListener("load",function(e){if(!pgOn||e.target.tagName!=="IMG")return;pgDirty(e.target);clearTimeout(pgImgTimer);pgImgTimer=setTimeout(function(){pgGoto(pgAnchor,pgAnchorY)},50)},true);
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
if(pgWant)pgEnter(hashTarget||savedEl||null,hashTarget?0:Number(store.get("pgy"))||0);else pgSync();
onScroll();
})();
${LOOKUP_SCRIPT}`;
