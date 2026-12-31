/* Cuentas y nube del estudio (Supabase).
   La clave de abajo es pública a propósito: solo dice a qué proyecto se llama.
   Los datos los protegen las reglas de la base (nube/base.sql) y, además, llegan
   cifrados desde esta página: en la base no se puede leer ningún caso. */
(() => {
'use strict';
const SITIO = 'https://ipezqafjtlpvperazrex.supabase.co', LLAVE = 'sb_publishable_Fihjr1sqj6X8iYzrIQxAxw_SIlB7WWc';
const sb = supabase.createClient(SITIO, LLAVE, { auth: { storageKey: 'estudio-cuenta', detectSessionInUrl: false, flowType: 'pkce' } });
const $ = (i) => document.getElementById(i), PARTES = 'respaldo-partes', TAB = Math.random().toString(36).slice(2);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let yo = null, avisado = 0, abre; const dentro = new Promise((r) => { abre = r; });

/* ---- Errores con los nombres que espera la página ---- */
const falla = (e) => {
  const c = e?.code || '', m = String(e?.message || '');
  if (c === '42501') revisa();
  return Object.assign(new Error(m), { code: ['P0002', '22023', '23514', '22P02'].includes(c) ? 'invalid_argument' : c === '53100' || /exceeded.*(size|quota)|read-only transaction/i.test(m) ? 'quota_exceeded' : 'unavailable' });
};
const pide = async (q) => { let r; try { r = await q; } catch (e) { throw falla(e); } if (r.error) throw falla(r.error); return r.data; };
const mio = async () => (await pide(sb.from('miembros').select('*').eq('user_id', yo.id)))[0];
let rev = 0;
async function revisa() { if (rev || !yo?.m) return; rev = 1; try { const m = await mio(); if (!m || !m.activo) location.reload(); } catch (e) { /* sin red: se verá luego */ } finally { rev = 0; } }

/* ---- Datos: todo se trae una vez y después solo lo que cambia ---- */
const C = new Map(), oyen = new Set(); let tope = 0, cargado = false, yendo = null, otra = false, cargando = null;
const de = (c) => { if (!C.has(c)) C.set(c, new Map()); return C.get(c); };
const foto = (l) => ({ docs: l.map(([id, f]) => ({ id, exists: true, data: () => f.d })), size: l.length, empty: !l.length, metadata: { fromCache: false, hasPendingWrites: false } });
function ve(o) {
  let l = [...de(o.col)].filter(([, f]) => !f.b).sort((a, b) => a[0] < b[0] ? -1 : 1);
  if (o.por) l.sort((a, b) => { const x = a[1].d[o.por], y = b[1].d[o.por]; return (x < y ? -1 : x > y ? 1 : 0) * (o.dir === 'desc' ? -1 : 1); });
  return foto(o.lim ? l.slice(0, o.lim) : l);
}
function aplica(filas) {
  const t = new Set();
  for (const r of filas) { const m = de(r.col), a = m.get(r.id); if (r.seq > tope) tope = r.seq; if (a && a.s >= r.seq) continue; m.set(r.id, { d: r.datos, b: r.borrado, s: r.seq }); t.add(r.col); }
  for (const o of oyen) if (t.has(o.col)) o.si(ve(o));
}
const COLS = 'col,id,datos,borrado,seq';
async function todo() {
  let c = 0; const l = [];
  for (;;) { const p = await pide(sb.from('docs').select(COLS).gt('seq', c).eq('borrado', false).not('col', 'in', `(${PARTES},auditoria)`).order('seq').limit(500)); l.push(...p); if (p.length < 500) break; c = p.at(-1).seq; }
  l.push(...await pide(sb.from('docs').select(COLS).eq('col', 'auditoria').eq('borrado', false).order('datos->ts', { ascending: false }).limit(100)));
  aplica(l); cargado = true; for (const o of oyen) o.si(ve(o));
}
const carga = () => cargando ||= (async () => { for (let i = 0; !cargado; i++) { try { await todo(); } catch (e) { await new Promise((r) => setTimeout(r, Math.min(15000, 1000 * 2 ** i))); } } })();
async function nuevo() {
  if (!cargado) return; if (yendo) { otra = true; return yendo; }
  yendo = (async () => { try { do { otra = false; for (;;) { const p = await pide(sb.from('docs').select(COLS).gt('seq', tope).neq('col', PARTES).order('seq').limit(200)); aplica(p); if (p.length < 200) break; } } while (otra); } catch (e) { otra = false; } finally { yendo = null; } })();
  return yendo;
}
/* Dos guardados simultáneos pueden terminar en otro orden: se repasa lo último. */
async function repasa() {
  if (!cargado) return;
  try { const p = await pide(sb.from('docs').select('col,id,seq').gt('seq', Math.max(0, tope - 60)).neq('col', PARTES)), f = p.filter((r) => !((de(r.col).get(r.id)?.s || 0) >= r.seq)); if (f.length) aplica(await pide(sb.from('docs').select(COLS).in('seq', f.map((r) => r.seq)))); } catch (e) { /* se repite solo */ }
}
let rt = 0; const cambio = () => { nuevo(); clearTimeout(rt); rt = setTimeout(repasa, 2500); };
async function escribe(ruta, datos, modo) { const [c, i] = parte(ruta); await pide(sb.rpc('escribe', { p_col: c, p_id: i, p_datos: datos || {}, p_modo: modo })); if (c !== PARTES) cambio(); }
const parte = (r) => { const p = r.split('/'); if (p.length !== 2) throw new TypeError('ruta'); return p; };
const doc = (ruta) => ({
  id: ruta.split('/').pop(), path: ruta,
  get: async () => { const [c, i] = parte(ruta), r = (await pide(sb.from('docs').select('datos').eq('col', c).eq('id', i).eq('borrado', false)))[0]; return { id: i, exists: !!r, data: () => r?.datos, metadata: { fromCache: false } }; },
  set: (d) => escribe(ruta, d, 'set'), update: (d) => escribe(ruta, d, 'upd'), delete: () => escribe(ruta, null, 'del'),
  acquire: async ({ holder, ttlMs }) => { const [c, i] = parte(ruta); return { acquired: !!await pide(sb.rpc('turno', { p_col: c, p_id: i, p_quien: holder, p_ms: ttlMs || 30000 })) }; },
});
const coleccion = (col, o = {}) => ({
  orderBy: (por, dir) => coleccion(col, { ...o, por, dir }), limit: (lim) => coleccion(col, { ...o, lim }), doc: (i) => doc(col + '/' + i),
  get: async () => foto((await pide(sb.from('docs').select('id,datos').eq('col', col).eq('borrado', false))).map((r) => [r.id, { d: r.datos }])),
  onSnapshot: (si) => { const x = { col, ...o, si }; oyen.add(x); if (cargado) queueMicrotask(() => si(ve(x))); else carga(); return () => oyen.delete(x); },
});

/* ---- Avisos en vivo y quién está conectado ---- */
let canal = null, unido = false, pres = {}, pares = null;
function escucha() {
  canal = sb.channel('estudio', { config: { private: true, presence: { key: TAB } } });
  canal.on('broadcast', { event: 'cambio' }, cambio);
  canal.on('presence', { event: 'sync' }, () => pares?.({ peers: Object.entries(canal.presenceState()).map(([k, l]) => { const p = l.at(-1); return { kind: 'viewer', by: p.u, presence: { v: p.v, c: p.c }, updatedAt: p.t, sameTab: k === TAB }; }) }));
  canal.subscribe((e) => { unido = e === 'SUBSCRIBED'; if (unido) { cambio(); if (pres.v) sigue(); } });
}
const sigue = async () => { if (unido) await canal.track({ ...pres, u: yo.id, t: Date.now() }); };
setInterval(() => { if (!document.hidden && cargado) { cambio(); revisa(); } }, 60000);
addEventListener('online', cambio); document.addEventListener('visibilitychange', () => { if (!document.hidden) cambio(); });

/* ---- Contraseña del estudio recordada en este equipo (llave no exportable) ---- */
const caja = (modo, f) => new Promise((r) => { try { const q = indexedDB.open('estudio-llave', 1); q.onupgradeneeded = () => q.result.createObjectStore('k'); q.onerror = () => r(null); q.onsuccess = () => { const t = q.result.transaction('k', modo), x = f(t.objectStore('k')); t.oncomplete = () => { q.result.close(); r(x?.result ?? null); }; t.onerror = t.onabort = () => { q.result.close(); r(null); }; }; } catch (e) { r(null); } });

/* ---- Lo que usa la página ---- */
const TIENE = {
  db: { doc, collection: (c) => coleccion(c) },
  user: { id: async () => yo.id, isOwner: async () => yo.m.dueno, can: async () => true, me: async () => ({ guest: false }) },
  assets: {
    upload: async (b) => { const id = crypto.randomUUID(), { error } = await sb.storage.from('archivos').upload(id + '.json', b, { contentType: 'application/json' }); if (error) throw Object.assign(new Error(error.message), { code: /quota|exceed|too large/i.test(error.message) ? 'quota_or_state' : 'upstream_error' }); return { id }; },
    delete: async (i) => { const { error } = await sb.storage.from('archivos').remove([i + '.json']); if (error) throw error; },
    lee: async (i) => { const { data, error } = await sb.storage.from('archivos').download(i + '.json'); return error ? { ok: false, status: +(error.statusCode || error.status || error.originalError?.status) || 0 } : new Response(data); },
  },
  downloads: { save: async ({ filename, data }) => { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])), a = document.createElement('a'); a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } },
  room: { onPeers: (f) => { pares = f; }, presence: async (p) => { pres = { ...pres, ...p }; await sigue(); } },
};
window.claude = { use: async (n) => { await dentro; return TIENE[n] || null; }, hot: { ready: (f) => { dentro.then(() => f({})); }, snapshot: () => {} } };
/* ---- Instalar como app ---- */
let ofrece = null; addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ofrece = e; });
const puesta = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/* ---- Avisos al celular: la nube solo recibe fechas y tipos, nunca nombres ni casos ---- */
const guia = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, n) => setTimeout(() => n(new Error('sin servicio')), 8000))]);
const sus = async () => (await guia()).pushManager.getSubscription();
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const pon = (q) => pide(sb.rpc('avisos_pon', { p_destino: q.endpoint, p_p256dh: b64(q.getKey('p256dh')), p_auth: b64(q.getKey('auth')) }));
const AV = {
  puede: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window ? Notification.permission === 'denied' ? 'negado' : 'si' : ios && !puesta() ? 'instalar' : 'no',
  activo: async () => { if (AV.puede() !== 'si' || Notification.permission !== 'granted') return false; const q = await sus(); if (!q) return false; const e = await pide(sb.rpc('avisos_estado', { p_destino: q.endpoint })); if (!e.activo) await pon(q); return true; },
  activa: async () => {
    if (await Notification.requestPermission() !== 'granted') return 'negado';
    const { publica } = await pide(sb.rpc('avisos_estado', { p_destino: '' })), g = await guia(); let q = await g.pushManager.getSubscription();
    if (q && q.options?.applicationServerKey && b64(q.options.applicationServerKey) !== publica) { await q.unsubscribe(); q = null; }
    q ||= await g.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publica });
    try { await pon(q); } catch (e) { await q.unsubscribe().catch(() => {}); throw e; } return 'si';
  },
  quita: async () => { if (!('serviceWorker' in navigator) || !('PushManager' in window) || !await navigator.serviceWorker.getRegistration()) return; const q = await sus(); if (!q) return; const d = q.endpoint; await q.unsubscribe(); await pide(sb.rpc('avisos_quita', { p_destino: d })); },
  prueba: async () => { const q = await sus(); return !!q && pide(sb.rpc('avisos_prueba', { p_destino: q.endpoint })); },
  fechas: (l) => pide(sb.rpc('avisos_fechas', { p_seq: tope, p_l: l })),
};
window.Nube = {
  instalada: puesta,
  instala: async () => { if (!ofrece) return false; const e = ofrece; ofrece = null; e.prompt(); return true; },
  pasos: () => ios ? '<ol class="pasos"><li>Abre esta página en Safari.</li><li>Toca el botón Compartir, el cuadrado con una flecha hacia arriba.</li><li>Elige «Añadir a pantalla de inicio» y luego «Añadir».</li></ol>' : /Android/.test(navigator.userAgent) ? '<ol class="pasos"><li>Abre esta página en Chrome.</li><li>Toca los tres puntos de arriba a la derecha.</li><li>Elige «Instalar app» o «Añadir a pantalla de inicio».</li></ol>' : '<ol class="pasos"><li>Abre esta página en Chrome o Edge.</li><li>Busca el ícono de instalar al final de la barra de direcciones, o entra al menú del navegador.</li><li>Elige «Instalar R&amp;R». Si no aparece, puede que ya esté instalada.</li></ol>',
  perfil: '', get correo() { return yo?.email || ''; },
  avisos: AV,
  salir: async () => { await Promise.race([AV.quita().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]); await Nube.olvida(); await sb.auth.signOut({ scope: 'local' }); location.reload(); },
  miembros: () => pide(sb.from('miembros').select('*').order('creado')),
  invita: (n, p) => pide(sb.rpc('invita', { p_nombre: n, p_perfil: p })),
  anula: (p) => pide(sb.rpc('anula', { p_perfil: p })),
  codigoClave: (u) => pide(sb.rpc('codigo_clave', { p_uid: u })),
  rescate: () => pide(sb.rpc('codigo_rescate')), hayRescate: () => pide(sb.rpc('rescate_estado')),
  acceso: (u, a) => pide(sb.rpc('acceso', { p_uid: u, p_activo: a })),
  cambia: async (antes, clave) => { const a = await sb.auth.signInWithPassword({ email: yo.email, password: antes }); if (a.error) return a.error.code === 'invalid_credentials' ? 'Tu clave actual no es correcta.' : 'No se pudo comprobar. Vuelve a intentarlo.'; const r = await sb.auth.updateUser({ password: clave }); return r.error ? dice(r.error) : ''; },
  enlace: (c) => location.origin + location.pathname + '#invitacion-' + c, enlaceClave: (c) => location.origin + location.pathname + '#clave-' + c,
  llave: async (w) => { const x = await caja('readonly', (t) => t.get(yo.id)); return x && x.w === w ? x.k : null; },
  recuerda: (k, w) => caja('readwrite', (t) => t.put({ k, w }, yo.id)), olvida: () => caja('readwrite', (t) => t.clear()),
};

/* ---- Entrar ---- */
const dice = (e) => ({ invalid_credentials: 'El correo o la clave no son correctos.', over_request_rate_limit: 'Demasiados intentos. Espera unos minutos.', user_banned: 'Tu cuenta está cerrada. Habla con Dirección.', same_password: 'Esa ya es tu clave. Elige otra.', weak_password: 'Esa clave es fácil de adivinar. Usa 8 caracteres o más.', codigo: 'Ese código no sirve: ya se usó, venció o tiene un error. Pide otro a Dirección.', correo: 'Revisa el correo.', clave: 'Usa entre 8 y 70 caracteres.', existe: 'Ese correo ya tiene cuenta. Entra con tu clave o usa otro correo.' }[e?.code || e] || 'No se pudo conectar. Revisa tu internet y vuelve a intentarlo.');
const campo = (i, l, t, a, v = '') => `<label><span class="lb">${l}</span><span class="in"><span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${t === 'email' ? 'M4 6h16v12H4zM4 7l8 6 8-6' : t === 'password' ? 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 017 0v3' : 'M4 7h16v10H4zM8 7v10'}"/></svg></span><input id="${i}" type="${t}" autocomplete="${a}" value="${esc(v)}" ${t === 'text' ? 'autocapitalize="characters" spellcheck="false"' : ''} required></span></label>`;
const verC = '<button type="button" class="b s ver_" data-n="ver">Mostrar clave</button>';
const err = (t) => { const e = document.querySelector('#gx .err'); if (e) e.textContent = t; };
function pinta(h) { $('app').hidden = true; $('gate').hidden = false; $('gx').innerHTML = h; $('gx').querySelector('input')?.focus({ preventScroll: true }); }
function forma(f) { const x = $('nf'); let oc = 0; x.onsubmit = async (e) => { e.preventDefault(); if (oc) return; oc = 1; const b = x.querySelector('.p'), t = b.textContent; b.textContent = 'Un momento'; err(''); try { await f(); } catch (z) { err(dice(z)); } oc = 0; if (b.isConnected) b.textContent = t; }; }
const cta = async (d) => { let r; try { r = await fetch(SITIO + '/functions/v1/cuentas', { method: 'POST', headers: { apikey: LLAVE, 'Content-Type': 'application/json' }, body: JSON.stringify(d) }); } catch (e) { throw 'red'; } const j = await r.json().catch(() => ({})); if (!r.ok) throw j.error || 'red'; return j; };
const entra = async (email, password) => { const r = await sb.auth.signInWithPassword({ email, password }); if (r.error) throw r.error; await pasa(r.data.session); };
const P = {
  entrar(correo = '', aviso = '') {
    pinta(`<img class="ap" src="iconos/rr-192-n6.png" alt="" width="112" height="112"><h1>R&amp;R</h1><p>${aviso || 'Tus casos, plazos y cobros en un solo lugar.'}</p><form id="nf">${campo('nc', 'Correo', 'email', 'username', correo)}${campo('nk', 'Clave', 'password', 'current-password')}${verC}<p class="err" role="alert"></p><button class="b p">Entrar</button><button type="button" class="ol_" data-n="olvide">Olvidé mi clave</button><p class="inv_">¿Te invitaron al estudio? <button type="button" class="ol_" data-n="crear">Crea tu cuenta</button></p></form>`);
    forma(() => entra($('nc').value.trim(), $('nk').value));
  },
  crear(codigo = '') {
    pinta(`<h1>Crea tu cuenta</h1><p>Usa tu correo y elige una clave solo tuya.</p><form id="nf">${campo('ni', 'Código de invitación', 'text', 'off', codigo)}${campo('nc', 'Correo', 'email', 'username')}${campo('nk', 'Clave, 8 caracteres o más', 'password', 'new-password')}${campo('n2', 'Repite la clave', 'password', 'new-password')}${verC}<p class="err" role="alert"></p><div class="bts"><button class="b p">Crear cuenta</button><button type="button" class="b" data-n="entrar">Ya tengo cuenta</button></div></form>`);
    forma(async () => { const k = $('nk').value, c = $('nc').value.trim(); if (k !== $('n2').value) return err('Las dos claves no coinciden.'); if (k.length < 8) return err(dice('clave')); await cta({ accion: 'crear', codigo: $('ni').value, correo: c, clave: k }); await entra(c, k); });
  },
  olvide(codigo = '') {
    pinta(`<h1>Elige otra clave</h1><p>Escribe tu código. Si diriges el estudio, usa tu código de rescate. Si eres del equipo, pídelo a Dirección: lo saca en Ajustes, Cuentas.</p><form id="nf">${campo('ni', 'Código', 'text', 'off', codigo)}${campo('nk', 'Clave nueva', 'password', 'new-password')}${campo('n2', 'Repítela', 'password', 'new-password')}${verC}<p class="err" role="alert"></p><div class="bts"><button class="b p">Cambiar clave</button><button type="button" class="b" data-n="entrar">Volver</button></div></form>`);
    forma(async () => { const k = $('nk').value; if (k !== $('n2').value) return err('Las dos claves no coinciden.'); if (k.length < 8) return err(dice('clave')); const r = await cta({ accion: 'clave', codigo: $('ni').value, clave: k }); await entra(r.correo, k); });
  },
  ver(b) { const l = [...document.querySelectorAll('#nk,#n2')], v = l[0].type === 'password'; l.forEach((x) => { x.type = v ? 'text' : 'password'; }); b.textContent = v ? 'Ocultar clave' : 'Mostrar clave'; },
  async salir() { await Nube.salir(); },
};
document.addEventListener('submit', (e) => { if (e.target.matches('[data-no]')) e.preventDefault(); });
document.addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (!b) return; const n = b.dataset.n; n === 'ver' ? P.ver(b) : P[n](); });
async function pasa(s) {
  yo = { id: s.user.id, email: s.user.email };
  const m = await mio();
  if (!m || !m.activo) { yo = null; await sb.auth.signOut({ scope: 'local' }); return P.entrar('', 'Tu acceso está cerrado. Habla con Dirección si crees que es un error.'); }
  yo.m = m; Nube.perfil = m.perfil || '';
  $('gx').innerHTML = '<h1>Abriendo el estudio</h1><p>Trayendo la información más reciente.</p>';
  escucha(); avisado = 1; abre();
}
sb.auth.onAuthStateChange((e, s) => { if (e === 'SIGNED_OUT' && avisado) location.reload(); if (s && yo && s.user.id !== yo.id) location.reload(); });
(async () => {
  const h = /^#(invitacion|clave)-([\w-]{10,40})$/.exec(location.hash); if (h) history.replaceState(null, '', location.pathname);
  const { data } = await sb.auth.getSession();
  if (h && !(data.session && h[1] === 'invitacion')) { if (data.session) await sb.auth.signOut({ scope: 'local' }); return h[1] === 'clave' ? P.olvide(h[2]) : P.crear(h[2]); }
  if (!data.session) return P.entrar();
  for (let i = 0; ; i++) { try { return await pasa(data.session); } catch (e) { pinta('<h1>Sin conexión</h1><p>Se abrirá sola cuando vuelva el internet.</p>'); await new Promise((r) => setTimeout(r, Math.min(15000, 1500 * 2 ** i))); } }
})();
})();
