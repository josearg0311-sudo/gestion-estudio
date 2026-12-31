-- Base del estudio en Supabase, en el orden en que se aplicó.

-- base_del_estudio
create extension if not exists pgcrypto with schema extensions;
create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;

create table public.miembros (
  user_id uuid primary key references auth.users(id) on delete cascade,
  correo text not null,
  nombre text not null default '',
  perfil text,
  dueno boolean not null default false,
  activo boolean not null default true,
  creado timestamptz not null default now()
);
create unique index miembros_un_dueno on public.miembros (dueno) where dueno;

create table privado.codigos (
  id uuid primary key default gen_random_uuid(),
  huella text not null unique,
  tipo text not null check (tipo in ('dueno','equipo','clave')),
  nombre text not null default '',
  perfil text,
  user_id uuid references auth.users(id) on delete cascade,
  correo text,
  vence timestamptz not null,
  usado timestamptz,
  creado timestamptz not null default now()
);

create sequence public.docs_seq;
create table public.docs (
  col text not null check (col ~ '^[a-z][a-z-]{0,40}$'),
  id text not null check (id ~ '^[A-Za-z0-9_.-]{1,80}$'),
  datos jsonb not null default '{}'::jsonb check (jsonb_typeof(datos) = 'object' and octet_length(datos::text) < 400000),
  borrado boolean not null default false,
  seq bigint not null default nextval('public.docs_seq'),
  por uuid,
  actualizado timestamptz not null default now(),
  primary key (col, id)
);
create index docs_seq_i on public.docs (seq);
create index docs_lg_i on public.docs (col, ((datos->>'ts')::bigint) desc) where col = 'historial';

create function privado.es_miembro() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.miembros m where m.user_id = (select auth.uid()) and m.activo) $$;
create function privado.es_dueno() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.miembros m where m.user_id = (select auth.uid()) and m.activo and m.dueno) $$;
grant usage on schema privado to authenticated;
revoke all on function privado.es_miembro(), privado.es_dueno() from public, anon;
grant execute on function privado.es_miembro(), privado.es_dueno() to authenticated;

alter table public.miembros enable row level security;
alter table public.docs enable row level security;
alter table privado.codigos enable row level security;
revoke all on public.miembros, public.docs from anon, authenticated;
revoke all on sequence public.docs_seq from anon, authenticated;
grant select on public.miembros, public.docs to authenticated;
create policy "ver la propia o todas si es dueno" on public.miembros for select to authenticated using (user_id = (select auth.uid()) or (select privado.es_dueno()));
create policy "el equipo lee" on public.docs for select to authenticated using ((select privado.es_miembro()));

-- Unica puerta para escribir.
create function public.escribe(p_col text, p_id text, p_datos jsonb, p_modo text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if not privado.es_miembro() then raise exception 'sin permiso' using errcode = '42501'; end if;
  if ((p_col = 'config' and p_id = 'clave') or p_col = 'llaves') and not privado.es_dueno() then raise exception 'sin permiso' using errcode = '42501'; end if;
  if p_modo = 'set' then
    insert into public.docs (col, id, datos, por) values (p_col, p_id, p_datos, auth.uid())
    on conflict (col, id) do update set datos = excluded.datos, borrado = false, seq = nextval('public.docs_seq'), por = excluded.por, actualizado = now()
    returning seq into v;
  elsif p_modo = 'upd' then
    update public.docs set datos = datos || p_datos, seq = nextval('public.docs_seq'), por = auth.uid(), actualizado = now()
    where col = p_col and id = p_id and not borrado returning seq into v;
    if v is null then raise exception 'no existe' using errcode = 'P0002'; end if;
  elsif p_modo = 'del' then
    if p_col = 'config' and p_id = 'clave' then raise exception 'la llave no se borra' using errcode = '42501'; end if;
    update public.docs set datos = '{}'::jsonb, borrado = true, seq = nextval('public.docs_seq'), por = auth.uid(), actualizado = now()
    where col = p_col and id = p_id and not borrado returning seq into v;
  else raise exception 'modo' using errcode = '22023'; end if;
  return v;
end $$;

-- Turno breve para que un solo equipo haga la copia diaria.
create function public.turno(p_col text, p_id text, p_quien text, p_ms int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare ok boolean;
begin
  if not privado.es_miembro() then raise exception 'sin permiso' using errcode = '42501'; end if;
  if p_col <> 'respaldos' or p_id <> 'turno' then raise exception 'sin permiso' using errcode = '42501'; end if;
  insert into public.docs as d (col, id, datos, por) values (p_col, p_id, jsonb_build_object('quien', left(p_quien, 60), 'hasta', extract(epoch from now()) * 1000 + least(greatest(p_ms, 1000), 600000)), auth.uid())
  on conflict (col, id) do update set datos = excluded.datos, borrado = false, seq = nextval('public.docs_seq')
  where coalesce((d.datos->>'hasta')::numeric, 0) < extract(epoch from now()) * 1000 or d.datos->>'quien' = left(p_quien, 60)
  returning true into ok;
  return coalesce(ok, false);
end $$;

-- Aviso inmediato a los demas equipos: solo dice que algo cambio.
create function privado.avisa() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.col <> 'respaldo-partes' then perform realtime.send(jsonb_build_object('s', new.seq), 'cambio', 'estudio', true); end if;
  return null;
end $$;
create trigger docs_avisa after insert or update on public.docs for each row execute function privado.avisa();
create policy "el equipo escucha" on realtime.messages for select to authenticated using ((select realtime.topic()) = 'estudio' and extension in ('broadcast','presence') and (select privado.es_miembro()));
create policy "el equipo se muestra" on realtime.messages for insert to authenticated with check ((select realtime.topic()) = 'estudio' and extension = 'presence' and (select privado.es_miembro()));

-- Codigos: se muestran una sola vez; se guarda solo su huella.
create function privado.nuevo_codigo(p_tipo text, p_nombre text, p_perfil text, p_uid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare a constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea := extensions.gen_random_bytes(16); c text := '';
begin
  for i in 0..15 loop c := c || substr(a, (get_byte(b, i) % 32) + 1, 1); end loop;
  insert into privado.codigos (huella, tipo, nombre, perfil, user_id, vence)
  values (encode(extensions.digest(c, 'sha256'), 'hex'), p_tipo, left(coalesce(p_nombre, ''), 80), left(p_perfil, 60), p_uid, now() + interval '7 days');
  return regexp_replace(c, '(.{4})(?=.)', '\1-', 'g');
end $$;
revoke all on function privado.nuevo_codigo(text,text,text,uuid) from public, anon, authenticated;

create function public.invita(p_nombre text, p_perfil text) returns text language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_dueno() then raise exception 'sin permiso' using errcode = '42501'; end if;
  if p_perfil is not null then update privado.codigos set vence = now() where perfil = p_perfil and usado is null and tipo = 'equipo'; end if;
  return privado.nuevo_codigo('equipo', p_nombre, p_perfil, null);
end $$;
create function public.codigo_clave(p_uid uuid) returns text language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_dueno() then raise exception 'sin permiso' using errcode = '42501'; end if;
  if not exists (select 1 from public.miembros where user_id = p_uid and activo) then raise exception 'no existe' using errcode = 'P0002'; end if;
  update privado.codigos set vence = now() where user_id = p_uid and usado is null and tipo = 'clave';
  return privado.nuevo_codigo('clave', '', null, p_uid);
end $$;
create function public.acceso(p_uid uuid, p_activo boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_dueno() or p_uid = auth.uid() then raise exception 'sin permiso' using errcode = '42501'; end if;
  update public.miembros set activo = p_activo where user_id = p_uid and not dueno;
  if not p_activo then
    delete from auth.sessions where user_id = p_uid;
    update privado.codigos set vence = now() where user_id = p_uid and usado is null;
  end if;
end $$;

-- Codigo de rescate: Direccion lo guarda fuera de la app por si olvida su propia clave. Vale una sola vez, 5 años.
create function public.codigo_rescate() returns text language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  if not privado.es_dueno() then raise exception 'sin permiso' using errcode = '42501'; end if;
  c := public.codigo_clave((select auth.uid()));
  update privado.codigos set vence = now() + interval '5 years' where huella = encode(extensions.digest(replace(c, '-', ''), 'sha256'), 'hex');
  return c;
end $$;
create function public.rescate_estado() returns boolean language sql stable security definer set search_path = '' as $$
  select privado.es_dueno() and exists (select 1 from privado.codigos where user_id = (select auth.uid()) and tipo = 'clave' and usado is null and vence > now() + interval '8 days') $$;
revoke all on function public.codigo_rescate(), public.rescate_estado() from public, anon, authenticated;
grant execute on function public.codigo_rescate(), public.rescate_estado() to authenticated;

-- Lo usa solo la funcion «cuentas» del servidor.
create function public.toma_codigo(p_huella text, p_tipos text[], p_correo text) returns table (id uuid, tipo text, nombre text, perfil text, user_id uuid)
language sql security definer set search_path = '' as $$
  update privado.codigos c set usado = now(), correo = lower(p_correo) where c.huella = p_huella and c.usado is null and c.vence > now() and c.tipo = any(p_tipos)
  returning c.id, c.tipo, c.nombre, c.perfil, c.user_id $$;
create function public.suelta_codigo(p_id uuid) returns void language sql security definer set search_path = '' as $$
  update privado.codigos set usado = null, correo = null where id = p_id $$;
create function public.cierra_sesiones(p_uid uuid) returns void language sql security definer set search_path = '' as $$
  delete from auth.sessions where user_id = p_uid $$;

revoke all on function public.escribe(text,text,jsonb,text), public.turno(text,text,text,int), public.invita(text,text), public.codigo_clave(uuid), public.acceso(uuid,boolean), public.toma_codigo(text,text[],text), public.suelta_codigo(uuid), public.cierra_sesiones(uuid), privado.avisa() from public, anon, authenticated;
grant execute on function public.escribe(text,text,jsonb,text), public.turno(text,text,text,int), public.invita(text,text), public.codigo_clave(uuid), public.acceso(uuid,boolean) to authenticated;
grant execute on function public.toma_codigo(text,text[],text), public.suelta_codigo(uuid), public.cierra_sesiones(uuid) to service_role;
grant select, insert, update, delete on public.miembros to service_role;

-- Nadie puede registrarse por su cuenta: hace falta un codigo recien usado con ese correo.
create function privado.solo_invitados() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from privado.codigos c where c.correo = lower(new.email) and c.usado > now() - interval '2 minutes' and c.tipo in ('dueno','equipo') and c.user_id is null) then
    raise exception 'Hace falta una invitacion';
  end if;
  return new;
end $$;
revoke all on function privado.solo_invitados() from public, anon, authenticated;
grant usage on schema privado to supabase_auth_admin;
grant execute on function privado.solo_invitados() to supabase_auth_admin;
create trigger solo_invitados before insert on auth.users for each row execute function privado.solo_invitados();

-- Archivos: ya llegan cifrados desde la pagina.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('archivos', 'archivos', false, 41943040, array['application/json']);
create policy "el equipo lee archivos" on storage.objects for select to authenticated using (bucket_id = 'archivos' and (select privado.es_miembro()));
create policy "el equipo sube archivos" on storage.objects for insert to authenticated with check (bucket_id = 'archivos' and (select privado.es_miembro()));
create policy "el equipo borra archivos" on storage.objects for delete to authenticated using (bucket_id = 'archivos' and (select privado.es_miembro()));

-- indice_auditoria
drop index if exists public.docs_lg_i;
create index docs_col_i on public.docs (col, borrado);

-- anula_invitacion
create function public.anula(p_perfil text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_dueno() then raise exception 'sin permiso' using errcode = '42501'; end if;
  update privado.codigos set vence = now() where perfil = p_perfil and usado is null and tipo = 'equipo';
end $$;
revoke all on function public.anula(text) from public, anon, authenticated;
grant execute on function public.anula(text) to authenticated;
