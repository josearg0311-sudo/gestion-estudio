// Crea la cuenta de quien trae un codigo de invitacion, o cambia la clave de quien trae un codigo de clave.
// Sin codigo valido no hace nada: el codigo es la autorizacion, por eso no pide sesion.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json' };
const di = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: H });
const mal = (error: string, status = 400) => di({ error }, status);
const huella = async (c: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(c)))].map((x) => x.toString(16).padStart(2, '0')).join('');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: H });
  if (req.method !== 'POST') return mal('metodo', 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return mal('datos'); }
  const accion = b.accion, codigo = String(b.codigo ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''), clave = String(b.clave ?? ''), correo = String(b.correo ?? '').trim().toLowerCase();
  if (codigo.length !== 16) return mal('codigo');
  if (clave.length < 8 || new TextEncoder().encode(clave).length > 72) return mal('clave');

  if (accion === 'crear') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || correo.length > 200) return mal('correo');
    const { data, error } = await sb.rpc('toma_codigo', { p_huella: await huella(codigo), p_tipos: ['dueno', 'equipo'], p_correo: correo });
    if (error) { console.error(error.code); return mal('falla', 500); }
    const c = data?.[0];
    if (!c) return mal('codigo');
    const u = await sb.auth.admin.createUser({ email: correo, password: clave, email_confirm: true });
    if (u.error || !u.data.user) {
      await sb.rpc('suelta_codigo', { p_id: c.id });
      const k = u.error?.code;
      return k === 'email_exists' ? mal('existe') : k === 'weak_password' ? mal('clave') : (console.error(k), mal('falla', 500));
    }
    const m = await sb.from('miembros').insert({ user_id: u.data.user.id, correo, nombre: c.nombre, perfil: c.perfil, dueno: c.tipo === 'dueno' });
    if (m.error) {
      console.error(m.error.code);
      await sb.auth.admin.deleteUser(u.data.user.id);
      await sb.rpc('suelta_codigo', { p_id: c.id });
      return mal('falla', 500);
    }
    return di({ ok: true });
  }

  if (accion === 'clave') {
    const { data, error } = await sb.rpc('toma_codigo', { p_huella: await huella(codigo), p_tipos: ['clave'], p_correo: null });
    if (error) { console.error(error.code); return mal('falla', 500); }
    const c = data?.[0];
    if (!c?.user_id) return mal('codigo');
    const u = await sb.auth.admin.updateUserById(c.user_id, { password: clave });
    if (u.error) { await sb.rpc('suelta_codigo', { p_id: c.id }); return u.error.code === 'weak_password' ? mal('clave') : mal('falla', 500); }
    await sb.rpc('cierra_sesiones', { p_uid: c.user_id });
    return di({ ok: true, correo: u.data.user?.email });
  }
  return mal('accion');
});
