if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
/* Avisa cuando hay una version nueva publicada: nadie se queda con una vieja abierta. */
(()=>{const mia=document.querySelector('meta[name=version]')?.content;let visto=0,ya=false;
const mira=async()=>{if(ya||document.hidden||Date.now()-visto<60000)return;visto=Date.now();try{const r=await fetch('version.txt?t='+Date.now(),{cache:'no-store'});if(!r.ok)return;const v=(await r.text()).trim();if(!/^[0-9a-f]{10}$/.test(v)||v===mia)return;ya=true;
const d=document.createElement('div');d.id='nueva_';d.setAttribute('role','status');const t=document.createElement('span');t.textContent='Hay una versión nueva de la página.';const b=document.createElement('button');b.className='b s';b.textContent='Actualizar';b.onclick=()=>location.reload();d.append(t,b);document.body.append(d)}catch(e){}};
setInterval(mira,180000);document.addEventListener('visibilitychange',mira);addEventListener('focus',mira);setTimeout(mira,5000)})();
