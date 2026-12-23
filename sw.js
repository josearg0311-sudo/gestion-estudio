/* Guarda la página (no los datos) para que abra rápido. Los datos siempre vienen de la nube. */
const V='estudio-4';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('estudio-')&&k!==V)await caches.delete(k);await clients.claim()})()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||!u.href.startsWith(self.registration.scope))return;const fijo=/\/(img|lib|iconos)\//.test(u.pathname);
e.respondWith((async()=>{const c=await caches.open(V),g=await c.match(e.request,{ignoreSearch:true});if(fijo&&g)return g;try{const r=await fetch(e.request,fijo?{}:{cache:'no-cache'});if(r.ok)c.put(u.origin+u.pathname,r.clone());return r}catch(x){if(g)return g;throw x}})())});
