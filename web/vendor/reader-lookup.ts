// The web reader's lookups: hover (or tap) a word for its definition, select
// a passage for its translation. Definitions come from English Wiktionary
// (free, no key), always shown first; with an API key, a language model adds
// the meaning in this sentence underneath as it streams in, and translates and explains selections. Nothing is fetched
// until the reader turns lookups on, and every answer is cached.
//
// Speed: a hovered word's lookup starts after 80 ms and the popup shows at
// 300 ms, so the answer is usually there when it opens. Wiktionary answers
// in a few hundred ms and shows first; the model's answer streams in below
// it. A selection's published translation is already in the page and shows
// at once.
//
// Plain JavaScript in a string, inlined into the reader. String.raw keeps
// regex escapes; the code avoids backticks and "${".

export { LOOKUP_CSS, LOOKUP_SCRIPT };

const LOOKUP_CSS = String.raw`
#lk{max-height:min(26em,60vh);overflow:auto}
#lk,#lkset{position:absolute;z-index:45;width:max-content;max-width:min(30em,calc(100vw - 16px));background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 32px rgba(0,0,0,.35);padding:.7em .95em .65em;font:14px/1.5 system-ui,sans-serif}
#lk .hw{font:600 1.05em Georgia,'Noto Serif',serif}
#lk .pos{font-style:italic;color:var(--muted);margin:.35em 0 .1em}
#lk ol{margin:.1em 0 .2em;padding-left:1.3em}
#lk li{margin:.1em 0}
#lk .form{color:var(--muted);font-size:.92em}
#lk .src-link{font-size:.8em;color:var(--muted);text-decoration:none;border:0}
#lk .ai{margin-top:.55em;padding-top:.5em;border-top:1px solid var(--line)}
#lk .ai.only{margin-top:.2em;padding-top:0;border-top:0}
#lk .ai .lbl,#lk .lbl{font-size:.78em;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin-bottom:.15em}
#lk .quote{font:italic 1em Georgia,'Noto Serif',serif;margin:0 0 .45em}
#lk .pub{position:relative;font:italic .95em Georgia,'Noto Serif',serif;color:var(--muted);max-height:12em;overflow:auto}
#lk .pub mark{background:var(--mark);color:inherit;font-style:normal;border-radius:2px}
#lk .pub mark.approx{background:transparent;color:var(--text);border-bottom:2px solid var(--mark)}
#lk .muted,#lkset .muted{color:var(--muted);font-size:.85em}
#lk .err{color:#d66}
#lk button.link,#lkset button.link{background:none;border:0;padding:0;color:var(--accent);cursor:pointer;font:inherit}
#lkset{position:fixed;right:12px;top:58px;max-width:min(24em,calc(100vw - 24px))}
#lkset h3{margin:0 0 .5em;font-size:1em}
#lkset label{display:block;margin:.45em 0}
#lkset input[type=text],#lkset input[type=password],#lkset select{width:100%;box-sizing:border-box;margin-top:.2em;background:var(--bg);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:5px 7px;font:inherit}
#lkset .row{display:flex;gap:.5em;align-items:center}
#define.on{color:var(--accent);border-color:var(--accent)}
body.define-on .src,body.define-on .tgt,body.define-on .solo{cursor:help}
@media (max-width:600px){#lk{position:fixed;left:8px!important;right:8px;bottom:8px;top:auto!important;width:auto;max-width:none;max-height:50vh;overflow:auto}}
@media print{#lk,#lkset{display:none}}
/* a book without translations: one column, no layout choices */
html[data-plain] .pair{display:block;max-width:var(--measure);margin-left:auto;margin-right:auto;padding-left:0;padding-right:0}
html[data-plain] .pair:hover{background:transparent}
html[data-plain] .tgt.none{display:none}
html[data-plain] body.layout-side .src{font-size:inherit;line-height:inherit}
html[data-plain] .bar .seg[aria-label=Layout],html[data-plain] #breaks{display:none}
`;

const LOOKUP_SCRIPT = String.raw`(function(){
var d=document,b=d.body,root=d.documentElement;
function sget(k){try{return localStorage.getItem(k)}catch(e){return null}}
function sset(k,v){try{if(v==null||v==="")localStorage.removeItem(k);else localStorage.setItem(k,v)}catch(e){}}
var P="bitextual-reader:";
var SRC=root.getAttribute("data-source-language")||"",TGT=root.getAttribute("data-target-language")||"";
var WIKI={fra:"fr",fre:"fr",spa:"es",eng:"en",deu:"de",ger:"de",ita:"it",por:"pt",nld:"nl",dut:"nl",rus:"ru",jpn:"ja",cmn:"zh",zho:"zh",chi:"zh",tur:"tr",pol:"pl",swe:"sv",cat:"ca",lat:"la",dan:"da",nor:"no",nob:"nb",fin:"fi",ces:"cs",cze:"cs",ell:"el",gre:"el",hun:"hu",ron:"ro",rum:"ro",ukr:"uk",ara:"ar",heb:"he",kor:"ko"};
function wikiLang(code){code=(code||"").toLowerCase().split("-")[0];return WIKI[code]||code.slice(0,2)}
// The reader's language: the translation's, or for a book without one, the browser's.
var TL=wikiLang(root.getAttribute("data-target-code")||"")||wikiLang(navigator.language||"en")||"en";
if(!TGT){try{TGT=new Intl.DisplayNames(["en"],{type:"language"}).of(TL)||""}catch(e){}TGT=TGT||"English"}
var WORDCH=/[\p{L}\p{M}'’\-]/u;

// ---- settings: off by default; the key is the website's when it is remembered
var cfg={define:sget(P+"define")==="1",source:sget(P+"source")||"wiktionary",selections:sget(P+"selections")!=="0",google:sget(P+"google")==="1",
 provider:sget(P+"provider")||"openrouter",model:sget(P+"model")||"",base:sget(P+"base")||"http://localhost:11434/v1"};
var memKey={};
function keyFor(p){return memKey[p]||sget("bitextual-epub:key:"+p)||""}
function modelName(){return cfg.model||(cfg.provider==="openai"?"gpt-6-luna":cfg.provider==="openrouter"?"openai/gpt-6-luna":"")}
function modelReady(){return cfg.provider==="local"?Boolean(modelName()):Boolean(keyFor(cfg.provider))}
function endpoint(){return cfg.provider==="openai"?"https://api.openai.com/v1/chat/completions":cfg.provider==="openrouter"?"https://openrouter.ai/api/v1/chat/completions":cfg.base.replace(/\/$/,"")+"/chat/completions"}

var defBtn=d.getElementById("define"),setBtn=d.getElementById("lookup-settings");
if(defBtn&&!defBtn.querySelector("svg"))defBtn.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.87 15.07l-2.54-2.51.03-.03c1.74-1.94 2.98-4.17 3.71-6.53H17V4h-7V2H8v2H1v1.99h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"/></svg>';
function setDefine(on){cfg.define=on;sset(P+"define",on?"1":null);b.classList.toggle("define-on",on);defBtn.classList.toggle("on",on);defBtn.setAttribute("aria-pressed",on?"true":"false");
 defBtn.title=on?"Definitions on: rest the pointer on a word (D)":"Definitions: off (D)";if(!on)hide()}
defBtn.onclick=function(){setDefine(!cfg.define)};
setDefine(cfg.define);

// ---- caches: memory, and this browser's storage for definitions
var mem=new Map();
function cached(k){if(mem.has(k))return mem.get(k);var s=sget(P+"c4:"+k);if(s){try{var v=JSON.parse(s);mem.set(k,v);return v}catch(e){}}return undefined}
function keep(k,v){mem.set(k,v);try{localStorage.setItem(P+"c4:"+k,JSON.stringify(v))}catch(e){}}
var inflight=new Map();
function once(k,make){if(inflight.has(k))return inflight.get(k);var p=make().finally(function(){inflight.delete(k)});inflight.set(k,p);return p}

// ---- Wiktionary: senses for the word's language; an inflected form leads to its base word
// A sense's own text: its sub-senses (nested lists, listed again as senses of
// their own) and examples left out, and long ones shortened.
function plain(html){var t=new DOMParser().parseFromString("<div>"+html+"</div>","text/html");t.querySelectorAll("sup,.reference,ol,ul,dl,style,link,script,.mw-ref").forEach(function(x){x.remove()});
 var s=t.body.textContent.replace(/\s+/g," ").trim();return s.length>180?s.slice(0,s.lastIndexOf(" ",170))+"…":s}
function formOf(html){var t=new DOMParser().parseFromString("<div>"+html+"</div>","text/html");if(!t.querySelector(".form-of-definition"))return null;
 var a=t.querySelector(".form-of-definition-link a")||[].slice.call(t.querySelectorAll(".form-of-definition a[href^='/wiki/']")).filter(function(x){return!/^\/wiki\/[^#]*:/.test(x.getAttribute("href"))}).pop();
 if(!a)return null;var m=(a.getAttribute("href")||"").match(/^\/wiki\/([^#?]+)/);return m?decodeURIComponent(m[1]).replace(/_/g," "):null}
// 404 means the word has no entry; a rate limit (429) or a network error is
// retried once after a pause and then reported, never cached as "not found".
function wiktFetch(word,retry){return fetch("https://en.wiktionary.org/api/rest_v1/page/definition/"+encodeURIComponent(word.replace(/ /g,"_")))
 .then(function(r){if(r.ok)return r.json();if(r.status===404)return null;throw new Error("HTTP "+r.status)})
 .catch(function(e){if(retry)throw e;return new Promise(function(ok){setTimeout(ok,700)}).then(function(){return wiktFetch(word,true)})})}
// Not followed to another word: notes on spelling and usage, not inflections.
var NOT_A_BASE=/^(misspelling|ellipsis|eye dialect|nonstandard|obsolete|archaic|dated|rare|pronunciation spelling|abbreviation|initialism|acronym|clipping|contraction|synonym)\b/i;
// Translingual entries (symbols, codes) are left out.
function wiktParse(json,lang){var entries=((json&&json[lang])||[]).filter(function(e){return e.language!=="Translingual"}),out=[],base=null,form="",formFirst=false,formPos="";
 entries.forEach(function(e,ei){var defs=[],own=0;(e.definitions||[]).forEach(function(x,xi){if(!x.definition)return;var t=plain(x.definition);if(!t)return;var f=formOf(x.definition);
   if(f&&!NOT_A_BASE.test(t)){if(!base){base=f;form=t;formPos=e.partOfSpeech||"";formFirst=out.length===0&&defs.length===0}}else own++;defs.push(t)});
  if(defs.length)out.push({pos:e.partOfSpeech||"",defs:defs.slice(0,4),own:own>0})});return {senses:out,base:base,form:form,formFirst:formFirst,formPos:formPos}}
function wiktionary(word,lang){var k="w:"+lang+":"+word,c=cached(k);if(c!==undefined)return Promise.resolve(c);
 return once(k,function(){
  return wiktFetch(word).then(function(j){var r=wiktParse(j,lang);
   if(!r.senses.length&&word!==word.toLowerCase())return wiktFetch(word.toLowerCase()).then(function(j2){return {r:wiktParse(j2,lang),w:word.toLowerCase()}});return {r:r,w:word}})
  .then(function(x){var r=x.r,res={word:x.w,senses:r.senses,base:null,form:r.form,formFirst:r.formFirst,baseSenses:[]};
   if(r.base&&r.base.toLowerCase()!==x.w.toLowerCase()){return wiktFetch(r.base).then(function(j3){res.base=r.base;// the base word's senses with the inflection's part of speech first
     var bs=wiktParse(j3,lang).senses;res.baseSenses=bs.filter(function(x){return x.pos===r.formPos}).concat(bs.filter(function(x){return x.pos!==r.formPos}));keep(k,res);return res})}
   keep(k,res);return res})});}

window.bitextualLookup={wiktionary:wiktionary};

// ---- the model, streamed
// Lookups ask for no reasoning: with gpt-6-luna that brings the first words
// from about 2.4 s to 0.5 s, with answers as good. A model that insists on
// reasoning gets the request again without the setting.
var noReasoning={};
// A failed fetch says only "NetworkError…"; say what couldn't be reached.
function unreachable(){return cfg.provider==="local"?"Couldn’t reach your local model at "+cfg.base+". Is it running, and does it allow requests from this page?":"Couldn’t reach "+(cfg.provider==="openai"?"OpenAI":"OpenRouter")+". Check your connection (or an ad or script blocker), then try again."}
function stream(messages,maxTokens,onText){
 var key=keyFor(cfg.provider),headers={"Content-Type":"application/json"};if(cfg.provider!=="local")headers.Authorization="Bearer "+key;
 if(cfg.provider==="openrouter")headers["X-Title"]="bitextual-epub reader";
 var body={model:modelName(),messages:messages,stream:true,max_tokens:maxTokens,temperature:0.2},id=cfg.provider+":"+modelName();
 if(noReasoning[id]!==false){if(cfg.provider==="openrouter")body.reasoning={enabled:false};else if(cfg.provider==="openai")body.reasoning_effort="none"}
 return fetch(endpoint(),{method:"POST",headers:headers,body:JSON.stringify(body)})
 .catch(function(){throw new Error(unreachable())})
 .then(function(res){if(!res.ok&&res.status===400&&(body.reasoning||body.reasoning_effort))return res.clone().text().then(function(t){if(/reason/i.test(t)){noReasoning[id]=false;return stream(messages,maxTokens,onText).then(function(x){return {done:x}})}return res});return res})
 .then(function(res){if(res&&res.done!==undefined)return res.done;if(!res.ok)return res.text().then(function(t){var m="";try{m=JSON.parse(t).error.message}catch(e){m=t.slice(0,160)}
   throw new Error(res.status===401?"The API key was refused.":res.status===402?"The API key is out of credit.":m||("HTTP "+res.status))});
  var rd=res.body.getReader(),dec=new TextDecoder(),buf="",full="";
  function pump(){return rd.read().then(function(x){if(x.done)return full;buf+=dec.decode(x.value,{stream:true});var lines=buf.split("\n");buf=lines.pop();
   lines.forEach(function(l){l=l.trim();if(l.indexOf("data:")!==0)return;var data=l.slice(5).trim();if(data==="[DONE]")return;
    try{var c=JSON.parse(data).choices[0].delta.content;if(c){full+=c;onText(full)}}catch(e){}});return pump()})}
  return pump()})}
function inContext(word,sentence,lang,onText){var k="m:"+modelName()+":"+lang+":"+word+":"+sentence.slice(0,160),c=cached(k);if(c!==undefined){onText(c);return Promise.resolve(c)}
 var name=lang===(root.getAttribute("data-source-code")||"")?SRC:TGT;
 return stream([{role:"system",content:"You are a concise bilingual dictionary for someone reading "+(name||"a")+" book. Answer in "+TGT+". No preamble."},
  {role:"user",content:"Word: "+word+"\nSentence: "+sentence+"\n\nOne line: the base form and part of speech in brackets, a colon, then what the word means in this sentence, in a few words. If it is part of an idiom, give the idiom's meaning."}],120,onText)
 .then(function(t){keep(k,t.trim());return t})}

// ---- Google Translate's free endpoint, for a passage with no translation
// when no model is set; only once the reader has asked for it.
function google(text){var k="g:"+TL+":"+text,c=cached(k);if(c!==undefined)return Promise.resolve(c);
 return once(k,function(){return fetch("https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl="+encodeURIComponent(TL)+"&dt=t&q="+encodeURIComponent(text))
  .then(function(r){if(!r.ok)throw new Error("HTTP "+r.status);return r.json()})
  .then(function(j){var t=((j&&j[0])||[]).map(function(x){return x&&x[0]||""}).join("").trim();if(!t)throw new Error("no translation");keep(k,t);return t})})}
function googleInto(ai,text,rect){ai.textContent="";ai.appendChild(el("div","lbl","Google Translate"));var tr=el("div",null,"…");ai.appendChild(tr);
 var more=el("button","link","Set a model in ⚙ to have passages explained too");more.onclick=function(){openSettings()};
 google(text).then(function(t){tr.textContent=t;ai.appendChild(more);place(rect)}).catch(function(){tr.className="err";tr.textContent="Google Translate isn’t answering right now. It limits free use per network, so this can last a while. Try again later, or set a model in ⚙.";ai.appendChild(more);place(rect)})}

// ---- the popup
var lk=null,lkFor=null,hideTimer=null;
function hide(){clearTimeout(hideTimer);if(lk){lk.remove();lk=null;lkFor=null}}
function place(rect){if(!lk)return;var w=lk.offsetWidth,h=lk.offsetHeight;lk.style.left=Math.max(scrollX+8,Math.min(rect.left+scrollX-12,scrollX+innerWidth-w-8))+"px";
 lk.style.top=(rect.bottom+h+12>innerHeight&&rect.top>h+70?rect.top+scrollY-h-6:rect.bottom+scrollY+6)+"px"}
function open(rect,id){hide();lk=d.createElement("div");lk.id="lk";lk.setAttribute("role","dialog");lkFor=id;
 lk.addEventListener("mouseenter",function(){clearTimeout(hideTimer)});lk.addEventListener("mouseleave",function(){hideSoon()});b.appendChild(lk);return lk}
function el(tag,cls,text){var e=d.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function hideSoon(){clearTimeout(hideTimer);hideTimer=setTimeout(function(){if(lk&&!lk.matches(":hover")&&!selPinned)hide()},280)}

function renderSenses(box,senses,limit){senses.slice(0,limit).forEach(function(s){box.appendChild(el("div","pos",s.pos));var ol=el("ol");s.defs.slice(0,3).forEach(function(t){ol.appendChild(el("li",null,t))});box.appendChild(ol)})}
function showWord(w){var pop=open(w.rect,w.key),lang=wikiLang(w.lang);
 pop.appendChild(el("div","hw",w.word));var body=el("div");body.appendChild(el("div","muted","Looking up…"));pop.appendChild(body);place(w.rect);
 var useModel=cfg.source==="model"&&modelReady();
 {
  wiktionary(w.word,lang).then(function(r){if(lkFor!==w.key)return;body.textContent="";
   // the word's own senses, and an inflection's base word: whichever the
   // dictionary lists first comes first
   var own=r.senses.filter(function(s){return s.own}).map(function(s){return {pos:s.pos,defs:s.defs.filter(function(t){return t!==r.form})}}).filter(function(s){return s.defs.length});
   function showBase(){body.appendChild(el("div","form",r.form||("form of "+r.base)));if(r.baseSenses.length){body.appendChild(el("div","hw",r.base));renderSenses(body,r.baseSenses,2)}}
   if(r.base&&(r.formFirst||!own.length)){showBase();if(own.length)body.appendChild(el("div","muted","Also: "+own.map(function(s){return s.pos.toLowerCase()+", "+s.defs[0]}).join("; ")))}
   else if(own.length||r.senses.length){renderSenses(body,own.length?own:r.senses,3);if(r.base){body.appendChild(el("div","muted","Also: "+r.form))}}
   else body.appendChild(el("div","muted","Not in Wiktionary."+(modelReady()?"":" Add a model in ⚙ for the meaning in this sentence.")));
   var a=el("a","src-link","Wiktionary ↗");a.href="https://en.wiktionary.org/wiki/"+encodeURIComponent(r.base||r.word)+"#"+encodeURIComponent((SRC&&lang===wikiLang(root.getAttribute("data-source-code"))?SRC:TGT).replace(/ /g,"_"));a.target="_blank";a.rel="noopener";body.appendChild(a);place(w.rect)}).catch(function(){if(lkFor!==w.key)return;body.textContent="";body.appendChild(el("div","muted","Couldn’t reach Wiktionary. Try again in a moment."));place(w.rect)})}
 if(useModel){var ai=el("div","ai");ai.appendChild(el("div","lbl","In this sentence"));var t=el("div",null,"…");ai.appendChild(t);pop.appendChild(ai);
  inContext(w.word,w.sentence,w.lang,function(x){if(lkFor===w.key){t.textContent=x;place(w.rect)}}).catch(function(e){if(lkFor===w.key){t.className="err";t.textContent=e.message}})}}

// ---- the word under the pointer
function caret(x,y){if(d.caretPositionFromPoint){var p=d.caretPositionFromPoint(x,y);return p&&{node:p.offsetNode,off:p.offset}}if(d.caretRangeFromPoint){var r=d.caretRangeFromPoint(x,y);return r&&{node:r.startContainer,off:r.startOffset}}return null}
function sentenceOf(text,at){var s=text.lastIndexOf(". ",at),s2=Math.max(s,text.lastIndexOf("! ",at),text.lastIndexOf("? ",at),text.lastIndexOf("; ",at));
 var e=text.slice(at).search(/[.!?;](\s|$)/);return text.slice(s2<0?0:s2+2,e<0?text.length:at+e+1).trim().slice(0,400)}
function wordAt(x,y){var c=caret(x,y);if(!c||!c.node||c.node.nodeType!==3)return null;var box=c.node.parentElement&&c.node.parentElement.closest(".src,.tgt,.solo");
 if(!box||c.node.parentElement.closest("a.fnref,.pb"))return null;var t=c.node.nodeValue,s=c.off,e=c.off;
 while(s>0&&WORDCH.test(t[s-1]))s--;while(e<t.length&&WORDCH.test(t[e]))e++;
 while(s<e&&/['’\-]/.test(t[s]))s++;while(e>s&&/['’\-]/.test(t[e-1]))e--;if(e-s<1)return null;
 var r=d.createRange();r.setStart(c.node,s);r.setEnd(c.node,e);var rect=r.getBoundingClientRect();
 if(x<rect.left-2||x>rect.right+2||y<rect.top-2||y>rect.bottom+2)return null;
 var word=t.slice(s,e);if(!/\p{L}/u.test(word))return null;
 // French and Italian elision: d’icelui, l’homme, qu’il → icelui, homme, il
 var el2=word.match(/^\p{L}{1,2}['’](\p{L}{2,}.*)$/u);if(el2){word=el2[1]}
 var lang=box.getAttribute("lang")||root.getAttribute("lang")||"";var full=box.textContent,pos=full.indexOf(t)+s;
 return {word:word,lang:lang,rect:rect,key:lang+":"+word+":"+Math.round(rect.top+scrollY)+":"+Math.round(rect.left),sentence:sentenceOf(full,pos<0?0:pos)}}

// A tap is told by the pointer that made it, so touch screens on laptops
// work too; with no pointer events, by the device.
var tapPointer=!matchMedia("(hover:hover) and (pointer:fine)").matches,tPre=null,tShow=null,lastKey=null;
d.addEventListener("pointerdown",function(e){tapPointer=e.pointerType==="touch"||e.pointerType==="pen"},{passive:true,capture:true});
d.addEventListener("mousemove",function(e){if(!cfg.define||selPinned)return;if(e.target.closest&&e.target.closest("#lk"))return;
 if(e.target.closest&&e.target.closest("#lkset,.bar,#toc,#fnpop")){lastKey=null;clearTimeout(tPre);clearTimeout(tShow);if(lk)hideSoon();return}
 var w=wordAt(e.clientX,e.clientY);var k=w&&w.key;if(k===lastKey)return;lastKey=k;clearTimeout(tPre);clearTimeout(tShow);
 if(!w){if(lk)hideSoon();return}
 if(lk&&lkFor===k){clearTimeout(hideTimer);return}
 tPre=setTimeout(function(){wiktionary(w.word,wikiLang(w.lang))},80);
 tShow=setTimeout(function(){showWord(w)},300)},{passive:true});
d.addEventListener("click",function(e){if(!tapPointer||!cfg.define)return;var s=getSelection();if(s&&!s.isCollapsed)return;
 if(e.target.closest("a,button,#lk,#lkset,.bar,#toc,#fnpop"))return;var w=wordAt(e.clientX,e.clientY);if(w){showWord(w)}else if(lk&&!e.target.closest("#lk"))hide()});

// ---- selections: the published translation at once, the model's streamed in
var selPinned=false,selTimer=null;
function sentences(text){return text.match(/[^.!?…]+[.!?…]+["»”’)\]]*\s*|[^.!?…]+$/g)||[text]}
// The likely matching sentence, for free: position in the paragraph, plus
// shared names, numbers and look-alike words (cultiver, cultivate).
function stems(text){var out={};(text.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").match(/\p{L}{4,}|\d+/gu)||[]).forEach(function(w){out[/\d/.test(w)?w:w.slice(0,5)]=1});return out}
function approxMatch(srcText,start,tgtText,sel){var ss=sentences(srcText),ts=sentences(tgtText),pos=0,i=0;for(;i<ss.length;i++){pos+=ss[i].length;if(pos>start)break}
 i=Math.min(i,ss.length-1);var want=stems(sel+" "+ss[i]),best=0,bestScore=-1;
 ts.forEach(function(t,j){var have=stems(t),shared=0;for(var k in want)if(have[k])shared++;var near=1-Math.abs((j+0.5)/ts.length-(i+0.5)/ss.length);var score=shared*3+near;if(score>bestScore){bestScore=score;best=j}});
 var before=ts.slice(0,best).join("");return {start:before.length,end:before.length+ts[best].length}}
function scrollMark(box){var m=box.querySelector("mark");if(m)box.scrollTop=Math.max(0,m.offsetTop-box.offsetTop-24)}
function markIn(box,text,start,end,cls){box.textContent="";box.appendChild(d.createTextNode(text.slice(0,start)));var m=el("mark",cls||null,text.slice(start,end));box.appendChild(m);box.appendChild(d.createTextNode(text.slice(end)))}
function showSelection(sel){var r=sel.getRangeAt(0),text=sel.toString().replace(/\s+/g," ").trim();
 var node=r.startContainer.nodeType===3?r.startContainer.parentElement:r.startContainer,box=node&&node.closest&&node.closest(".src,.tgt,.solo");if(!box)return;
 var pair=box.closest(".pair"),isSrc=box.classList.contains("src")||box.classList.contains("solo"),rect=r.getBoundingClientRect();
 if(!/\s/.test(text)&&cfg.define){var w={word:text,lang:box.getAttribute("lang")||"",rect:rect,key:"sel:"+text,sentence:sentenceOf(box.textContent,box.textContent.indexOf(text))};showWord(w);return}
 var pop=open(rect,"sel:"+text);selPinned=true;pop.appendChild(el("div","quote","“"+(text.length>220?text.slice(0,220)+"…":text)+"”"));
 var other=pair&&pair.querySelector(isSrc?".tgt:not(.none)":".src"),otherText=other?other.textContent.replace(/\s+/g," ").trim():"",pub=null;
 if(otherText){pop.appendChild(el("div","lbl",isSrc?(pair.querySelector(".tgt.mt")?"Machine translation of the paragraph":"Published translation"):"Original"));pub=el("div","pub");pop.appendChild(pub);
  var srcText=box.textContent.replace(/\s+/g," "),at=srcText.indexOf(text);var m=approxMatch(srcText,at<0?0:at,otherText,text);markIn(pub,otherText,m.start,m.end,"approx");scrollMark(pub)}
 var ai=el("div","ai");pop.appendChild(ai);
 if(!cfg.selections){}else if(!modelReady()&&!otherText){
  // no translation here and no model: Google's free translation, once asked for
  if(cfg.google)googleInto(ai,text,rect);else{var gb=el("button","link","Translate with Google (free)");gb.onclick=function(){cfg.google=true;sset(P+"google","1");googleInto(ai,text,rect)};ai.appendChild(gb);
   ai.appendChild(el("div","muted","or set a model in ⚙ to translate and explain passages"))}}
 else if(!modelReady()){var btn=el("button","link","Translate and explain with a model…");btn.onclick=function(){openSettings()};ai.appendChild(btn)}
 else{ai.appendChild(el("div","lbl","Translation"));var tr=el("div",null,"…");ai.appendChild(tr);var notes=el("div","muted");ai.appendChild(notes);
  var ctx=(isSrc?box:other||box).textContent.replace(/\s+/g," ").trim().slice(0,1600);
  var k="s:"+modelName()+":"+text+":"+ctx.length,c=cached(k);
  function show(full){var t=full.match(/TRANSLATION:\s*([\s\S]*?)(?=\n\s*(PUBLISHED|NOTES):|$)/i),p=full.match(/PUBLISHED:\s*([\s\S]*?)(?=\n\s*NOTES:|$)/i),n=full.match(/NOTES:\s*([\s\S]*)$/i);
   tr.textContent=t?t[1].trim():"…";notes.textContent=n?n[1].trim():"";
   if(p&&pub&&(n||/\n/.test(p[1]))){var q=p[1].trim().replace(/^["“«]|["”»]$/g,"");var at2=q&&q.toLowerCase()!=="none"?otherText.toLowerCase().indexOf(q.toLowerCase()):-1;if(at2>=0){markIn(pub,otherText,at2,at2+q.length);scrollMark(pub)}}place(rect)}
  if(c!==undefined)show(c);else stream([{role:"system",content:"You help someone read a "+(SRC||"foreign-language")+" book with a "+TGT+" translation beside it. Be brief and exact. Answer in "+TGT+"."},
   {role:"user",content:(isSrc?"Passage: ":"Original passage: ")+ctx+(otherText&&isSrc?"\nPublished translation of the passage: "+otherText.slice(0,1600):"")+"\n\nSelected: "+text+
    "\n\nAnswer in exactly this form:\nTRANSLATION: a faithful translation of the selected words"+(isSrc?"":" (they are from the translation: give the original words they render)")+"\nPUBLISHED: "+(isSrc&&otherText?"the exact words of the published translation that render the selection, copied character for character, or none":"none")+"\nNOTES: one or two short sentences on meaning, idiom or register, and why the published translator worded it so, if it differs"}],
   350,show).then(function(full){keep(k,full);show(full)}).catch(function(e){tr.className="err";tr.textContent=e.message})}
 place(rect)}
function checkSelection(){var s=getSelection();if(!s||s.isCollapsed||!s.rangeCount){if(selPinned){selPinned=false;hide()}return}
 var t=s.toString().trim();if(t.length<2||t.length>2000)return;var n=s.anchorNode&&(s.anchorNode.nodeType===3?s.anchorNode.parentElement:s.anchorNode);
 if(!n||!n.closest||!n.closest(".src,.tgt,.solo")||n.closest("#lk"))return;if(lk&&lkFor==="sel:"+t.replace(/\s+/g," "))return;showSelection(s)}
d.addEventListener("selectionchange",function(){clearTimeout(selTimer);selTimer=setTimeout(checkSelection,tapPointer?600:250)});
d.addEventListener("mousedown",function(e){if(lk&&!e.target.closest("#lk")){selPinned=false;hide()}});
d.addEventListener("keydown",function(e){if(e.key==="Escape"&&(lk||setPanel)){selPinned=false;hide();closeSettings();e.stopPropagation();return}
 if((e.key==="d"||e.key==="D")&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!(e.target.closest&&e.target.closest("input,select,textarea"))){setDefine(!cfg.define)}},true);
addEventListener("scroll",function(){if(lk&&!selPinned&&!tapPointer)hide()},{passive:true});

// ---- settings
var setPanel=null;
function closeSettings(){if(setPanel){setPanel.remove();setPanel=null}}
function openSettings(){hide();if(setPanel){closeSettings();return}setPanel=el("div");setPanel.id="lkset";var barEl=d.querySelector(".bar");setPanel.style.top=Math.round((barEl?barEl.getBoundingClientRect().bottom:50)+6)+"px";setPanel.setAttribute("role","dialog");setPanel.setAttribute("aria-label","Lookup settings");
 setPanel.innerHTML='<h3>Definitions and translations</h3>'+
 '<p class="muted">Definitions come from Wiktionary (free).</p>'+
 '<label><input type="checkbox" id="lkctx"> Add the meaning in this sentence, from a model (about $0.0001 a word)</label>'+
 '<label><input type="checkbox" id="lksel"> Translate and explain selected passages with the model ($0.0001–0.001 each)</label>'+
 '<label><input type="checkbox" id="lkgoog"> Without a model, translate passages that have no translation with Google Translate (free)</label>'+
 '<label>Provider<select id="lkprov"><option value="openrouter">OpenRouter</option><option value="openai">OpenAI</option><option value="local">Local server</option></select></label>'+
 '<label>Model<input type="text" id="lkmodel" spellcheck="false"></label>'+
 '<label id="lkbaserow">Server address<input type="text" id="lkbase" spellcheck="false"></label>'+
 '<label id="lkkeyrow">API key<input type="password" id="lkkey" autocomplete="off" spellcheck="false" placeholder="Paste a key"></label>'+
 '<label class="row" id="lkremrow"><input type="checkbox" id="lkrem"> Remember the key in this browser</label>'+
 '<p class="muted" id="lkstate"></p><p class="muted">Words and passages go only to Wiktionary, the provider you choose and, if turned on, Google Translate, straight from this page.</p>'+
 '<button type="button" class="link" id="lkclose">Close</button>';
 b.appendChild(setPanel);var q=function(id){return setPanel.querySelector("#"+id)};
 q("lkctx").checked=cfg.source==="model";q("lkctx").onchange=function(){cfg.source=q("lkctx").checked?"model":"wiktionary";sset(P+"source",cfg.source);refresh()};
 q("lkgoog").checked=cfg.google;q("lkgoog").onchange=function(){cfg.google=q("lkgoog").checked;sset(P+"google",cfg.google?"1":null)};
 q("lksel").checked=cfg.selections;q("lksel").onchange=function(){cfg.selections=q("lksel").checked;sset(P+"selections",cfg.selections?"1":"0")};
 q("lkprov").value=cfg.provider;q("lkprov").onchange=function(){cfg.provider=q("lkprov").value;sset(P+"provider",cfg.provider);q("lkmodel").value=cfg.model||"";refresh()};
 q("lkmodel").value=cfg.model;q("lkmodel").oninput=function(){cfg.model=q("lkmodel").value.trim();sset(P+"model",cfg.model);refresh()};
 q("lkbase").value=cfg.base;q("lkbase").oninput=function(){cfg.base=q("lkbase").value.trim();sset(P+"base",cfg.base)};
 q("lkkey").onchange=function(){var v=q("lkkey").value.trim();q("lkkey").value="";if(!v)return;memKey[cfg.provider]=v;if(q("lkrem").checked)sset("bitextual-epub:key:"+cfg.provider,v);refresh()};
 q("lkclose").onclick=closeSettings;
 function refresh(){var local=cfg.provider==="local";q("lkbaserow").hidden=!local;q("lkkeyrow").hidden=local;q("lkremrow").hidden=local;q("lkmodel").placeholder=modelName()||"e.g. qwen3:8b";
  var k=keyFor(cfg.provider);q("lkstate").textContent=local?(modelName()?"Ready: "+modelName():"Enter the model your server runs."):k?"Key ready (…"+k.slice(-4)+")"+(sget("bitextual-epub:key:"+cfg.provider)===k?", remembered in this browser":", for this visit only"):(cfg.source==="model"||cfg.selections?"A key is needed for the model. Without one, words come from Wiktionary.":"")}
 refresh()}
setBtn.onclick=function(e){e.stopPropagation();openSettings()};
d.addEventListener("click",function(e){if(setPanel&&!e.target.closest("#lkset,#lookup-settings"))closeSettings()});
})();`;
