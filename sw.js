const CACHE='mein-budget-v1.6';
const base=self.registration.scope;
const files=['index.html','app.js','cloud-sync.js','celebration.js','celebration.css','manifest.json','icon.png','icon192.png'];
const url=f=>new URL(f,base).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(files.map(f=>new Request(url(f),{cache:'reload'})));await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('mein-budget-')&&key!==CACHE)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{const req=event.request;if(req.method!=='GET'||!req.url.startsWith(base))return;event.respondWith((async()=>{const cache=await caches.open(CACHE);if(req.mode==='navigate'){try{return await fetch(req);}catch{return await cache.match(url('index.html'))||Response.error();}}return await cache.match(req,{ignoreSearch:true})||fetch(req);})());});
