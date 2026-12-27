/* Envía los avisos al celular. La base decide qué toca y a quién; aquí solo se cifra y se entrega.
   Solo la base puede llamarla: trae un secreto que nadie más tiene. */
import webpush from 'npm:web-push@3.6.7';
const URL_ = Deno.env.get('SUPABASE_URL')!, K = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const rpc = async (f: string, d: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/rpc/${f}`, { method: 'POST', headers: { apikey: K, Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
  const t = await r.text(); if (!r.ok) throw new Error(`${f} ${r.status}`); return t ? JSON.parse(t) : null;
};
type M = { destino: string; p256dh: string; auth: string; marca: string; cuerpo: string };
Deno.serve(async (req) => {
  const s = req.headers.get('x-secreto') || '';
  if (req.method !== 'POST' || !/^[0-9a-f]{64}$/.test(s)) return new Response('no', { status: 403 });
  try {
    let t = await rpc('avisos_toma', { p_secreto: s });
    if (t.falta) { const k = webpush.generateVAPIDKeys(); await rpc('avisos_llaves', { p_secreto: s, p_publica: k.publicKey, p_privada: k.privateKey }); t = await rpc('avisos_toma', { p_secreto: s }); }
    const suelta: unknown[] = [], muertos: string[] = [];
    await Promise.all((t.l as M[]).map(async (m) => {
      try {
        const d = webpush.generateRequestDetails({ endpoint: m.destino, keys: { p256dh: m.p256dh, auth: m.auth } }, JSON.stringify({ t: 'R&R', b: m.cuerpo, m: m.marca }),
          { vapidDetails: { subject: 'https://example.com', publicKey: t.publica, privateKey: t.privada }, TTL: m.marca[0] === 'h' ? 3600 : 21600, urgency: 'high', contentEncoding: 'aes128gcm' });
        const h = { ...d.headers } as Record<string, string>; delete h['Content-Length'];
        const r = await fetch(d.endpoint, { method: 'POST', headers: h, body: new Uint8Array(d.body), redirect: 'manual', signal: AbortSignal.timeout(12000) });
        await r.body?.cancel();
        if (r.status === 404 || r.status === 410) muertos.push(m.destino); else if (!r.ok) { console.log('entrega', r.status); suelta.push({ destino: m.destino, marca: m.marca }); }
      } catch (e) { console.log('entrega', (e as Error).name); suelta.push({ destino: m.destino, marca: m.marca }); }
    }));
    if (suelta.length || muertos.length) await rpc('avisos_falla', { p_secreto: s, p_suelta: suelta, p_muertos: muertos });
    return Response.json({ enviados: t.l.length - suelta.length - muertos.length, fallas: suelta.length, bajas: muertos.length });
  } catch (e) { console.log((e as Error).message); return new Response('no', { status: /40[13]/.test((e as Error).message) ? 403 : 500 }); }
});
