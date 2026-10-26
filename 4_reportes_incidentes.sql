-- ---------- Correo(s) con acceso al informe OEA ----------
create or replace function public.es_correo_oea(correo text)
returns boolean language sql immutable as $$
  select lower(trim(correo)) in (
    'auditoria@lacampana.co'    
  );
$$;

-- Permitir el rol 'oea' en perfiles
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.perfiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%rol%'
  loop execute format('alter table public.perfiles drop constraint %I', c); end loop;
end $$;
alter table public.perfiles add constraint perfiles_rol_check check (rol in ('usuario','admin','oea'));

-- El rol sale SIEMPRE de las listas de correos (nadie se lo puede cambiar)
create or replace function public.forzar_rol()
returns trigger language plpgsql as $$
begin
  new.rol := case when public.es_correo_admin(new.email) then 'admin'
                  when public.es_correo_oea(new.email)   then 'oea'
                  else 'usuario' end;
  return new;
end; $$;
update public.perfiles set email = email;   -- recalcula el rol de todos

create or replace function public.es_oea()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and rol = 'oea');
$$;

-- ---------- Tabla de reportes ----------
create table if not exists public.reportes (
  id                 bigint generated always as identity primary key,
  creado_en          timestamptz not null default now(),
  creado_por         uuid not null default auth.uid() references public.perfiles(id),
  creado_por_nombre  text,
  fecha              date not null,                                   -- fecha del incidente
  usuario            text not null check (char_length(usuario) between 2 and 120),
  sede               text not null,
  empleados_mes      integer not null check (empleados_mes >= 0),     -- cantidad de empleados en el mes
  descripcion        text check (char_length(descripcion) <= 5000),
  evidencia_path     text,                                            -- ruta del archivo en Storage
  evidencia_nombre   text
);

-- Guardar quién lo registró y validar la evidencia
create or replace function public.preparar_reporte()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.creado_por := auth.uid();
  new.creado_en := now();
  select nombre into new.creado_por_nombre from public.perfiles where id = auth.uid();
  -- Un usuario solo puede adjuntar archivos de su propia carpeta
  if new.evidencia_path is not null and new.evidencia_path not like auth.uid()::text || '/%' then
    new.evidencia_path := null; new.evidencia_nombre := null;
  end if;
  return new;
end; $$;

drop trigger if exists antes_reporte on public.reportes;
create trigger antes_reporte before insert on public.reportes
for each row execute function public.preparar_reporte();

-- ---------- Seguridad ----------
alter table public.reportes enable row level security;

drop policy if exists "admin reportes"      on public.reportes;
drop policy if exists "ver reportes"        on public.reportes;
drop policy if exists "crear reportes"      on public.reportes;
drop policy if exists "admin edita reportes" on public.reportes;
drop policy if exists "admin borra reportes" on public.reportes;
drop policy if exists "oea edita reportes"   on public.reportes;
drop policy if exists "oea borra reportes"   on public.reportes;

create policy "ver reportes" on public.reportes for select
  using (creado_por = auth.uid() or public.es_oea());
create policy "crear reportes" on public.reportes for insert
  with check (creado_por = auth.uid());
create policy "oea edita reportes" on public.reportes for update
  using (public.es_oea()) with check (public.es_oea());
create policy "oea borra reportes" on public.reportes for delete
  using (public.es_oea());

-- ---------- Archivos de evidencia (Supabase Storage, carpeta PRIVADA) ----------
-- Cada usuario sube a su carpeta: evidencias/<su-id>/...
insert into storage.buckets (id, name, public, file_size_limit)
values ('evidencias', 'evidencias', false, 10485760)   -- máximo 10 MB por archivo
on conflict (id) do update set public = false, file_size_limit = 10485760;

drop policy if exists "admin ve evidencias"     on storage.objects;
drop policy if exists "admin sube evidencias"   on storage.objects;
drop policy if exists "admin borra evidencias"  on storage.objects;
drop policy if exists "ver evidencias"          on storage.objects;
drop policy if exists "subir evidencias"        on storage.objects;
drop policy if exists "oea borra evidencias"    on storage.objects;

create policy "ver evidencias" on storage.objects for select to authenticated
  using (bucket_id = 'evidencias' and (public.es_oea() or name like auth.uid()::text || '/%'));

create policy "subir evidencias" on storage.objects for insert to authenticated
  with check (bucket_id = 'evidencias' and name like auth.uid()::text || '/%');

create policy "oea borra evidencias" on storage.objects for delete to authenticated
  using (bucket_id = 'evidencias' and public.es_oea());

-- Sistemas no puede cambiarle la contraseña a la cuenta OEA desde la página
-- (así nadie de Sistemas puede entrar como Jaired y ver los reportes)
create or replace function public.admin_cambiar_clave(p_usuario uuid, p_clave text)
returns void language plpgsql security definer set search_path = public, extensions as $f$
begin
  if not public.es_admin() then
    raise exception 'No autorizado: solo Sistemas puede cambiar contraseñas';
  end if;
  if exists (select 1 from public.perfiles where id = p_usuario and rol = 'oea') then
    raise exception 'La contraseña de la cuenta OEA no se puede cambiar desde aquí';
  end if;
  if p_clave is null or char_length(p_clave) < 6 then
    raise exception 'La contraseña debe tener mínimo 6 caracteres';
  end if;
  update auth.users
  set encrypted_password = extensions.crypt(p_clave, extensions.gen_salt('bf')), updated_at = now()
  where id = p_usuario;
  if not found then raise exception 'Usuario no encontrado'; end if;
end; $f$;

notify pgrst, 'reload schema';
