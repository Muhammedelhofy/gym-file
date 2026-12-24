/* Gym File: opens the app without internet.
   It only stores the app's own page, icons, exercise photos and fonts. It never sees or stores workouts,
   sign-in or cloud requests: those pass straight through.
   Page: internet first (so a new version always arrives), the saved copy if there is no answer in time.
   Photos and fonts: saved copy first. If a photo file is ever replaced under the same name, raise the number in IMGS. */
var PAGE="gymfile-page-1", IMGS="gymfile-img-1", FONTS="gymfile-font-1";
var HOME=new URL("./",self.location.href).href;
var WAIT=3000;

/* a Wi-Fi login page or an error page must never replace the saved app */
function isApp(r){
if(!r||!r.ok||r.redirected||r.type!=="basic") return Promise.resolve(false);
return r.clone().text().then(function(t){ return t.indexOf("gymFile_v1")>0&&/<\/(script|html)>\s*$/.test(t.slice(-200)); },function(){ return false; });
}
function fetchPage(){
return fetch(HOME,{cache:"no-cache",credentials:"same-origin"}).then(function(r){
return isApp(r).then(function(ok){
if(!ok) return {ok:false,r:r};
return caches.open(PAGE).then(function(c){ return c.put(HOME,r.clone()); }).then(null,function(){}).then(function(){ return {ok:true,r:r}; });
});
});
}
function page(e){
return caches.open(PAGE).then(function(c){ return c.match(HOME); }).then(null,function(){}).then(function(saved){
var net=fetchPage();
e.waitUntil(net.then(null,function(){}));
if(!saved) return net.then(function(x){ return x.r.redirected?fetch(e.request):x.r; });
return new Promise(function(res){
var t=setTimeout(function(){ res(saved); },WAIT);
net.then(function(x){ clearTimeout(t); res(x.ok?x.r:saved); },function(){ clearTimeout(t); res(saved); });
});
});
}
/* saved copy first; "wait" gives up after a while so the app can fall back to the small photo */
function saved(name,key,req,wait){
return caches.open(name).then(function(c){
return c.match(key).then(function(hit){
if(hit) return hit;
var net=fetch(req).then(function(r){ if(r.ok&&r.type!=="opaque"&&!r.redirected&&!/text\/html/.test(r.headers.get("content-type")||"")) c.put(key,r.clone()).then(null,function(){}); return r; });
if(!wait) return net;
return Promise.race([net,new Promise(function(res){ setTimeout(function(){ res(Response.error()); },wait); })]);
});
}).then(null,function(){ return Response.error(); });
}
function font(u){ return saved(FONTS,u,new Request(u,{mode:"cors",credentials:"omit"}),3000); } /* never hold the screen back for a font */

self.addEventListener("install",function(e){
self.skipWaiting();
e.waitUntil(fetchPage().then(function(x){
if(!x.ok) throw new Error("not the app");
return caches.open(PAGE);
}).then(function(c){ return Promise.all(["manifest.json","icon.svg","icon-192.png"].map(function(f){ return c.add(HOME+f).then(null,function(){}); })); }));
});
self.addEventListener("activate",function(e){
e.waitUntil(caches.keys().then(function(ks){
return Promise.all(ks.map(function(k){ if(/^gymfile-/.test(k)&&[PAGE,IMGS,FONTS].indexOf(k)<0) return caches.delete(k); }));
}).then(function(){ return self.clients.claim(); }));
});
self.addEventListener("fetch",function(e){
var q=e.request; if(q.method!=="GET") return;
var u=new URL(q.url), own=u.href.split(/[?#]/)[0];
if(q.mode==="navigate"){ if(own===HOME||own===HOME+"index.html") e.respondWith(page(e)); return; }
if(u.hostname==="fonts.googleapis.com"||u.hostname==="fonts.gstatic.com"){ e.respondWith(font(u.href)); return; }
if(own.indexOf(HOME)!==0) return;
if(own.indexOf(HOME+"img/")===0){ e.respondWith(saved(IMGS,own,q,own.indexOf(HOME+"img/full/")===0?6000:0)); return; }
if(/\/(manifest\.json|icon\.svg|icon-192\.png)$/.test(own)) e.respondWith(fetch(q).then(null,function(){ return caches.match(own).then(function(r){ return r||Response.error(); }); }));
});

/* the page asks for this a few seconds after opening: save the small photos and fonts that are still missing */
var warming=null;
self.addEventListener("message",function(e){
if(e.data!=="warm") return;
if(!warming) warming=warm().then(function(){ warming=null; },function(){ warming=null; });
e.waitUntil(warming);
});
function warm(){
return caches.open(PAGE).then(function(c){ return c.match(HOME); }).then(function(r){ return r?r.text():""; }).then(function(t){
var m, list=[], seen={}, re=/\bimg ?[:=] ?"([A-Za-z0-9_-]+)"/g;
while((m=re.exec(t))) if(!seen[m[1]]){ seen[m[1]]=1; list.push(HOME+"img/"+m[1]+"_0.jpg",HOME+"img/"+m[1]+"_1.jpg"); }
var css=(/https:\/\/fonts\.googleapis\.com\/css2[^"]+/.exec(t)||[""])[0].replace(/&amp;/g,"&");
var fonts=!css?Promise.resolve():font(css).then(function(r){ return r.ok?r.text():""; }).then(function(s){
var us=[]; s.split("/*").forEach(function(b){ if(/^ latin \*\//.test(b)){ var f=/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/.exec(b); if(f) us.push(f[1]); } });
return Promise.all(us.map(font));
}).then(null,function(){});
return Promise.all([fonts,caches.open(IMGS).then(function(c){ return c.keys(); }).then(function(ks){
var have={}; ks.forEach(function(k){ have[k.url]=1; });
var todo=list.filter(function(u){ return !have[u]; }), fails=0;
function next(){ var u=todo.shift(); if(!u||fails>5) return; /* a stuck connection must not block the rest */
var ctl=new AbortController(), t=setTimeout(function(){ ctl.abort(); },15000);
return saved(IMGS,u,new Request(u,{signal:ctl.signal})).then(function(r){ clearTimeout(t); if(!r.ok) fails++; return next(); }); }
return Promise.all([next(),next(),next()]);
})]);
});
}
