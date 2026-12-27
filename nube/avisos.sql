-- Avisos al celular. Aquí solo hay fechas y el tipo de cada una (plazo, audiencia, cita, tarea):
-- nunca nombres, casos ni descripciones, que siguen cifrados.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table privado.avisos_llave (
  uno boolean primary key default true check (uno),
  publica text, privada text,
  secreto text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  fechas_seq bigint not null default 0
);
insert into privado.avisos_llave default values;
create table privado.avisos_equipos (
  destino text primary key, user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null, auth text not null, prueba timestamptz, creado timestamptz not null default now()
);
create index avisos_equipos_user on privado.avisos_equipos (user_id);
create table privado.avisos_fechas (user_id uuid not null, dia date not null, hora time, clase text not null check (clase in ('plazo','audiencia','cita','tarea')));
create index avisos_fechas_dia on privado.avisos_fechas (dia);
create table privado.avisos_hechos (
  destino text not null references privado.avisos_equipos(destino) on delete cascade,
  marca text not null, cuando timestamptz not null default now(), primary key (destino, marca)
);
alter table privado.avisos_llave enable row level security;
alter table privado.avisos_equipos enable row level security;
alter table privado.avisos_fechas enable row level security;
alter table privado.avisos_hechos enable row level security;
revoke all on privado.avisos_llave, privado.avisos_equipos, privado.avisos_fechas, privado.avisos_hechos from public, anon, authenticated;

create function privado.avisos_cuenta(p bigint, a bigint, c bigint, t bigint) returns text language sql immutable set search_path to '' as $$
  with l as (select x, row_number() over (order by o) n, count(*) over () k from (values
    (1, case when p > 0 then p || case when p = 1 then ' plazo' else ' plazos' end end),
    (2, case when a > 0 then a || case when a = 1 then ' audiencia' else ' audiencias' end end),
    (3, case when c > 0 then c || case when c = 1 then ' cita' else ' citas' end end),
    (4, case when t > 0 then t || case when t = 1 then ' tarea' else ' tareas' end end)) v(o, x) where x is not null)
  select coalesce(string_agg(case when n = 1 then '' when n = k then ' y ' else ', ' end || x, '' order by n), '') from l $$;

create function privado.avisos_por_enviar(p_ahora timestamptz) returns table (destino text, p256dh text, auth text, marca text, cuerpo text)
language sql stable security definer set search_path to '' as $$
  with r as (select p_ahora at time zone 'America/Lima' t),
  h as (select t::date d, t::time h, t, extract(isodow from t)::int dw from r),
  f as (select x.* from privado.avisos_fechas x join public.miembros m on m.user_id = x.user_id and m.activo),
  man as (select f.user_id,
      privado.avisos_cuenta(count(*) filter (where dia = h.d and clase = 'plazo'), count(*) filter (where dia = h.d and clase = 'audiencia'), count(*) filter (where dia = h.d and clase = 'cita'), count(*) filter (where dia = h.d and clase = 'tarea')) hoy,
      count(*) filter (where dia < h.d) ven, count(*) filter (where dia = h.d + 3 and clase = 'plazo') tres, h.d, h.dw
    from f cross join h where h.h >= '07:30' and h.h < '10:00' group by f.user_id, h.d, h.dw),
  tar as (select f.user_id, h.d, f.dia, privado.avisos_cuenta(count(*) filter (where clase = 'plazo'), count(*) filter (where clase = 'audiencia'), count(*) filter (where clase = 'cita'), count(*) filter (where clase = 'tarea')) tx
    from f cross join h where h.h >= '17:30' and h.h < '20:30' and (f.dia = h.d + 1 or (h.dw = 5 and f.dia = h.d + 3)) group by f.user_id, h.d, f.dia),
  m as (
    select user_id, 'm-' || d marca, concat_ws(' ',
        case when hoy <> '' then 'Hoy tienes ' || hoy || '.' end,
        case when tres > 0 then 'En 3 días ' || case when tres = 1 then 'vence 1 plazo.' else 'vencen ' || tres || ' plazos.' end end,
        case when ven > 0 then 'Hay ' || ven || case when ven = 1 then ' vencido' else ' vencidos' end || ' sin cerrar.' end) cuerpo
      from man where hoy <> '' or tres > 0 or (ven > 0 and dw = 1)
    union all
    select user_id, 't-' || d, string_agg(case when dia = d + 1 then 'Mañana' else 'El lunes' end || ' tienes ' || tx || '.', ' ' order by dia) from tar group by user_id, d
    union all
    select f.user_id, 'h-' || f.dia || '-' || f.hora || '-' || f.clase, 'Hoy a las ' || to_char(f.hora, 'HH24:MI') || ' tienes ' || case f.clase when 'plazo' then 'un plazo' else 'una ' || f.clase end || '.'
      from f cross join h where f.hora is not null and f.dia + f.hora > h.t + interval '5 minutes' and f.dia + f.hora <= h.t + interval '65 minutes' group by f.user_id, f.dia, f.hora, f.clase)
  select e.destino, e.p256dh, e.auth, m.marca, m.cuerpo from m join privado.avisos_equipos e on e.user_id = m.user_id
    where not exists (select 1 from privado.avisos_hechos x where x.destino = e.destino and x.marca = m.marca)
  union all
  select e.destino, e.p256dh, e.auth, 'p-' || extract(epoch from e.prueba)::bigint, 'Listo: los avisos llegan a este equipo.' from privado.avisos_equipos e
    join public.miembros m on m.user_id = e.user_id and m.activo
    where e.prueba > p_ahora - interval '15 minutes' and not exists (select 1 from privado.avisos_hechos x where x.destino = e.destino and x.marca = 'p-' || extract(epoch from e.prueba)::bigint) $$;

create function privado.avisos_llama() returns void language sql security definer set search_path to '' as $$
  select net.http_post(url => 'https://ipezqafjtlpvperazrex.supabase.co/functions/v1/avisos', body => '{}'::jsonb,
    headers => jsonb_build_object('Content-Type', 'application/json', 'x-secreto', (select secreto from privado.avisos_llave)), timeout_milliseconds => 30000) $$;
create function privado.avisos_pulso() returns void language plpgsql security definer set search_path to '' as $$
begin
  delete from privado.avisos_hechos where cuando < now() - interval '10 days';
  if exists (select 1 from privado.avisos_por_enviar(now())) then perform privado.avisos_llama(); end if;
end $$;
revoke execute on function privado.avisos_cuenta(bigint,bigint,bigint,bigint), privado.avisos_por_enviar(timestamptz), privado.avisos_llama(), privado.avisos_pulso() from public, anon, authenticated;

-- Solo para la función que envía
create function public.avisos_toma(p_secreto text, p_ahora timestamptz default now()) returns jsonb language plpgsql security definer set search_path to '' as $$
declare k privado.avisos_llave; l jsonb;
begin
  select * into k from privado.avisos_llave where secreto = p_secreto;
  if not found then raise exception 'sin permiso' using errcode = '42501'; end if;
  if k.publica is null then return jsonb_build_object('falta', true); end if;
  with p as (select * from privado.avisos_por_enviar(p_ahora) limit 200),
  i as (insert into privado.avisos_hechos (destino, marca) select destino, marca from p on conflict do nothing returning destino, marca)
  select coalesce(jsonb_agg(to_jsonb(p)), '[]') into l from p join i using (destino, marca);
  return jsonb_build_object('publica', k.publica, 'privada', k.privada, 'l', l);
end $$;
create function public.avisos_llaves(p_secreto text, p_publica text, p_privada text) returns void language sql security definer set search_path to '' as $$
  update privado.avisos_llave set publica = p_publica, privada = p_privada where secreto = p_secreto and publica is null $$;
create function public.avisos_falla(p_secreto text, p_suelta jsonb, p_muertos text[]) returns void language plpgsql security definer set search_path to '' as $$
begin
  if not exists (select 1 from privado.avisos_llave where secreto = p_secreto) then raise exception 'sin permiso' using errcode = '42501'; end if;
  delete from privado.avisos_equipos where destino = any (p_muertos);
  delete from privado.avisos_hechos h using jsonb_array_elements(p_suelta) s where h.destino = s->>'destino' and h.marca = s->>'marca';
end $$;
revoke execute on function public.avisos_toma(text,timestamptz), public.avisos_llaves(text,text,text), public.avisos_falla(text,jsonb,text[]) from public, anon, authenticated;
grant execute on function public.avisos_toma(text,timestamptz), public.avisos_llaves(text,text,text), public.avisos_falla(text,jsonb,text[]) to service_role;

-- Para el equipo
create function public.avisos_estado(p_destino text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not privado.es_miembro() then raise exception 'sin permiso' using errcode = '42501'; end if;
  return jsonb_build_object('publica', (select publica from privado.avisos_llave), 'activo', exists (select 1 from privado.avisos_equipos where destino = p_destino and user_id = auth.uid()));
end $$;
create function public.avisos_pon(p_destino text, p_p256dh text, p_auth text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if not privado.es_miembro() then raise exception 'sin permiso' using errcode = '42501'; end if;
  if length(p_destino) > 1000 or p_p256dh !~ '^[\w-]{80,100}$' or p_auth !~ '^[\w-]{16,40}$'
    or p_destino !~ '^https://(fcm\.googleapis\.com|web\.push\.apple\.com|([a-z0-9-]+\.)+(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))/' then raise exception 'destino' using errcode = '22023'; end if;
  delete from privado.avisos_equipos where destino = p_destino and user_id <> auth.uid();
  insert into privado.avisos_equipos (destino, user_id, p256dh, auth) values (p_destino, auth.uid(), p_p256dh, p_auth)
    on conflict (destino) do update set p256dh = excluded.p256dh, auth = excluded.auth;
  delete from privado.avisos_equipos where user_id = auth.uid() and destino not in (select destino from privado.avisos_equipos where user_id = auth.uid() order by (destino = p_destino) desc, creado desc limit 10);
end $$;
create function public.avisos_quita(p_destino text) returns void language sql security definer set search_path to '' as $$
  delete from privado.avisos_equipos where destino = p_destino and user_id = auth.uid() $$;
create function public.avisos_prueba(p_destino text) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if not privado.es_miembro() then raise exception 'sin permiso' using errcode = '42501'; end if;
  update privado.avisos_equipos set prueba = now() where destino = p_destino and user_id = auth.uid() and (prueba is null or prueba < now() - interval '15 seconds');
  if not found then return false; end if;
  perform privado.avisos_llama(); return true;
end $$;
create function public.avisos_fechas(p_seq bigint, p_l jsonb) returns boolean language plpgsql security definer set search_path to '' as $$
declare v bigint;
begin
  if not privado.es_miembro() then raise exception 'sin permiso' using errcode = '42501'; end if;
  if jsonb_typeof(p_l) <> 'array' or jsonb_array_length(p_l) > 3000 then raise exception 'lista' using errcode = '22023'; end if;
  select fechas_seq into v from privado.avisos_llave where uno for update;
  if p_seq < v or p_seq > (select coalesce(max(seq), 0) from public.docs) then return false; end if;
  delete from privado.avisos_fechas where user_id is not null;
  insert into privado.avisos_fechas (user_id, dia, hora, clase)
    select (x->>'u')::uuid, (x->>'d')::date, nullif(x->>'h', '')::time, x->>'k' from jsonb_array_elements(p_l) x;
  update privado.avisos_llave set fechas_seq = p_seq where uno;
  return true;
end $$;
revoke execute on function public.avisos_estado(text), public.avisos_pon(text,text,text), public.avisos_quita(text), public.avisos_prueba(text), public.avisos_fechas(bigint,jsonb) from public, anon;
grant execute on function public.avisos_estado(text), public.avisos_pon(text,text,text), public.avisos_quita(text), public.avisos_prueba(text), public.avisos_fechas(bigint,jsonb) to authenticated;

select cron.schedule('estudio-avisos', '*/10 * * * *', 'select privado.avisos_pulso()');
