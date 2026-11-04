-- ---------- PERFILES ----------
create table if not exists public.perfiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  nombre     text not null,
  sede       text not null,
  rol        text not null default 'usuario' check (rol in ('usuario','admin')),
  creado_en  timestamptz not null default now()
);

-- ---------- TICKETS ----------
create table if not exists public.tickets (
  id                bigint generated always as identity primary key,  -- No. de ticket consecutivo
  creado_en         timestamptz not null default now(),                -- fecha y hora de creación
  actualizado_en    timestamptz not null default now(),
  resuelto_en       timestamptz,                                       -- fecha y hora de solución
  usuario_id        uuid not null default auth.uid() references public.perfiles(id),
  solicitante       text,
  email             text,
  sede              text,
  asunto            text not null,
  descripcion       text not null,
  tipo              text not null check (tipo in ('Hardware','Software','Red / Internet','Impresoras','Correo','Usuarios y accesos','Telefonía','Otro')),
  prioridad         text not null check (prioridad in ('Baja','Media','Alta','Crítica')),
  asignado_a        text not null check (asignado_a in ('Mateo','Oscar','Esteban','Santiago')),
  estado            text not null default 'Abierto' check (estado in ('Abierto','En proceso','En espera','Resuelto','Cerrado')),
  solucion          text
);

-- ---------- CORREOS ADMINISTRADORES ----------
create or replace function public.es_correo_admin(correo text)
returns boolean language sql immutable as $$
  select lower(trim(correo)) in (
    'sistemas@lacampana.co',
    'sistemasnogalescampana@gmail.com',
    'lilianaibanez@lacampana.co',
    'ivanibanez@lacampana.co',
    'campsistem789@gmail.com'
  );
$$;

-- ---------- FUNCIÓN----------
create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path = public as $$
select exists (select 1 from public.perfiles where id = auth.uid() and rol = 'admin');
$$;

-- ---------- crear perfil automáticamente al registrarse ----------
create or replace function public.crear_perfil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfiles (id, email, nombre, sede, rol)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'nombre', new.email),
          coalesce(new.raw_user_meta_data->>'sede', 'Sin sede'),
          case when public.es_correo_admin(new.email) then 'admin' else 'usuario' end);
  return new;
end; $$;

drop trigger if exists al_registrarse on auth.users;
create trigger al_registrarse after insert on auth.users
for each row execute function public.crear_perfil();

-- ---------- completar datos del ticket y fechas ----------
create or replace function public.preparar_ticket()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.perfiles;
begin
  if tg_op = 'INSERT' then
    select * into p from public.perfiles where id = new.usuario_id;
    new.solicitante := p.nombre;
    new.email       := p.email;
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

drop trigger if exists antes_ticket on public.tickets;
create trigger antes_ticket before insert or update on public.tickets
for each row execute function public.preparar_ticket();

-- ---------- SEGURIDAD ----------
alter table public.perfiles enable row level security;
alter table public.tickets  enable row level security;

drop policy if exists "ver perfil" on public.perfiles;
create policy "ver perfil" on public.perfiles for select
  using (id = auth.uid() or public.es_admin());

drop policy if exists "ver tickets" on public.tickets;
create policy "ver tickets" on public.tickets for select
  using (usuario_id = auth.uid() or public.es_admin());

drop policy if exists "crear tickets" on public.tickets;
create policy "crear tickets" on public.tickets for insert
  with check (usuario_id = auth.uid());

drop policy if exists "admin actualiza" on public.tickets;
create policy "admin actualiza" on public.tickets for update
  using (public.es_admin()) with check (public.es_admin());

drop policy if exists "admin elimina" on public.tickets;
create policy "admin elimina" on public.tickets for delete
  using (public.es_admin());

-- ---------- TIEMPO REAL ----------
do $$ begin
  alter publication supabase_realtime add table public.tickets;
exception when others then null; end $$;

insert into public.perfiles (id, email, nombre, sede)
select u.id, u.email,
       coalesce(u.raw_user_meta_data->>'nombre', u.email),
       coalesce(u.raw_user_meta_data->>'sede', 'Sin sede')
from auth.users u
where not exists (select 1 from public.perfiles p where p.id = u.id);

-- ---------- Ajustar el rol de TODOS según la lista de correos admin ----------
update public.perfiles
set rol = case when public.es_correo_admin(email) then 'admin' else 'usuario' end;

-- Nadie puede cambiarse el rol a sí mismo: el rol siempre sale de la lista de correos
create or replace function public.forzar_rol()
returns trigger language plpgsql as $$
begin
  new.rol := case when public.es_correo_admin(new.email) then 'admin' else 'usuario' end;
  return new;
end; $$;
drop trigger if exists rol_por_correo on public.perfiles;
create trigger rol_por_correo before insert or update on public.perfiles
for each row execute function public.forzar_rol();

-- ---------- Límites de tamaño ----------
do $$ begin
  alter table public.tickets add constraint tickets_asunto_len check (char_length(asunto) between 3 and 150);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.tickets add constraint tickets_desc_len check (char_length(descripcion) between 5 and 5000);
exception when duplicate_object then null; end $$;

-- Refrescar la API para que reconozca los cambios
notify pgrst, 'reload schema';