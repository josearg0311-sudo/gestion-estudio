/* Guarda la página (no los datos) para que abra rápido. Los datos siempre vienen de la nube. */
const V='estudio-10';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('estudio-')&&k!==V)await caches.delete(k);await clients.claim()})()));
/* Con buena señal, siempre lo último de la red. Si la red tarda más de 0,7 s, abre lo guardado (página y programas de la
   misma versión, nunca mezclados) y por detrás renueva todo junto para la próxima vez. */
const NUC=['app.js','nube.js','instala.js'],lenta=new Map(),K=u=>u.origin+u.pathname;
const renueva=async(c,r)=>{const t=await r.clone().text(),v=(t.match(/app\.js\?v=([0-9a-f]+)/)||[])[1]||'',l=await Promise.all(NUC.map(f=>fetch(f+'?v='+v,{cache:'no-cache'})));if(l.every(x=>x.ok))await Promise.all([c.put(self.registration.scope,r.clone()),...NUC.map((f,i)=>c.put(new URL(f,self.registration.scope).href,l[i]))])};
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||!u.href.startsWith(self.registration.scope)||/version\.txt$/.test(u.pathname))return;const fijo=/\/(img|lib|iconos)\//.test(u.pathname),nav=e.request.mode==='navigate';
let fin;e.waitUntil(new Promise(r=>fin=r));
e.respondWith((async()=>{const c=await caches.open(V),g=await c.match(nav?self.registration.scope:e.request,{ignoreSearch:true});
if(g&&(fijo||lenta.has(e.clientId)&&!/manifest/.test(u.pathname))){fin();return g}
const red=fetch(e.request,fijo?{}:{cache:'no-cache'});
if(nav&&g&&(await Promise.all(NUC.map(f=>c.match(new URL(f,self.registration.scope).href,{ignoreSearch:true})))).every(Boolean)){
const r=await Promise.race([red.catch(()=>null),new Promise(r=>setTimeout(r,700))]);
if(!r||!r.ok){lenta.set(e.resultingClientId,1);red.then(x=>x.ok&&renueva(c,x)).catch(()=>{}).finally(fin);return g}
await c.put(self.registration.scope,r.clone());fin();return r}
try{const r=await red;if(r.ok)await c.put(nav?self.registration.scope:K(u),r.clone());fin();return r}catch(x){fin();if(g)return g;throw x}})())});

/* Avisos al celular: el mensaje solo dice cuántas fechas hay, sin nombres ni casos */
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){}e.waitUntil(self.registration.showNotification(d.t||'R&R',{body:d.b||'Tienes fechas por revisar.',tag:d.m||'aviso',icon:'iconos/rr-192-n6.png',badge:'iconos/aviso.png',lang:'es'}))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const l=await clients.matchAll({type:'window',includeUncontrolled:true}),c=l.find(x=>x.url.startsWith(self.registration.scope));if(c)return c.focus();return clients.openWindow(self.registration.scope+'#agenda')})())});
