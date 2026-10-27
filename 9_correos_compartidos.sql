alter table public.perfiles add column if not exists correo text;

create or replace function public.correo_base(correo text)
returns text language sql immutable as $$
  select regexp_replace(lower(trim(correo)), '\+[^@]*@', '@');
$$;

-- Se calcula siempre en la base de datos (nadie lo puede falsear)
create or replace function public.derivar_correo()
returns trigger language plpgsql as $$
begin
  new.correo := public.correo_base(new.email);
  return new;
end; $$;

drop trigger if exists correo_por_email on public.perfiles;
create trigger correo_por_email before insert or update on public.perfiles
for each row execute function public.derivar_correo();

update public.perfiles set email = email;   -- llena "correo" en los que ya existen
create index if not exists perfiles_correo_idx on public.perfiles (correo);

-- Cuentas registradas con un correo (la página las usa para iniciar sesión)
create or replace function public.cuentas_de_correo(p_correo text)
returns setof text language sql stable security definer set search_path = public as $$
  select email from public.perfiles
  where correo = public.correo_base(p_correo)
  order by creado_en
  limit 20;
$$;
revoke execute on function public.cuentas_de_correo(text) from public;
grant execute on function public.cuentas_de_correo(text) to anon, authenticated;

-- En los tickets se guarda el correo real (para responderle a la persona)
create or replace function public.preparar_ticket()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.perfiles;
begin
  if tg_op = 'INSERT' then
    select * into p from public.perfiles where id = new.usuario_id;
    new.solicitante := p.nombre;
    new.email       := coalesce(p.correo, p.email);
    new.sede        := p.sede;
    new.estado      := 'Abierto';
    new.creado_en   := now();
  end if;
  new.actualizado_en := now();
  if new.estado in ('Resuelto','Cerrado') and new.resuelto_en is null then
    new.resuelto_en := now();
  elsif new.estado not in ('Resuelto','Cerrado') then
    new.resuelto_en := null;
  end if;
  return new;
end; $$;

-- Asignar contraseña desde "Usuarios": no permitir que dos personas del
-- mismo correo queden con la misma contraseña (si no, no se distinguen)
create or replace function public.admin_cambiar_clave(p_usuario uuid, p_clave text)
returns void language plpgsql security definer set search_path = public, extensions as $f$
declare v_correo text;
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
  select correo into v_correo from public.perfiles where id = p_usuario;
  if exists (
    select 1 from public.perfiles p join auth.users u on u.id = p.id
    where p.correo = v_correo and p.id <> p_usuario
      and u.encrypted_password = extensions.crypt(p_clave, u.encrypted_password)
  ) then
    raise exception 'Otra persona con el mismo correo ya usa esa contraseña. Elige una diferente.';
  end if;
  update auth.users
  set encrypted_password = extensions.crypt(p_clave, extensions.gen_salt('bf')), updated_at = now()
  where id = p_usuario;
  if not found then raise exception 'Usuario no encontrado'; end if;
end; $f$;

notify pgrst, 'reload schema';
