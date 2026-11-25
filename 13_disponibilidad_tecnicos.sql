-- =====================================================================
--  MESA DE AYUDA - DISPONIBILIDAD DE TÉCNICOS (Disponible / Ausente)
--  - Cada técnico (administrador) se marca Disponible o Ausente.
--  - A un técnico AUSENTE no se le pueden asignar tickets nuevos
--    (ni reasignárselos). La base de datos lo valida.
--  Ejecuta TODO este archivo en Supabase > SQL Editor > Run (una sola vez).
-- =====================================================================

create table if not exists public.tecnicos_estado (
  nombre          text primary key,
  disponible      boolean not null default true,
  nota            text,                         -- motivo o fecha de regreso (opcional)
  actualizado_en  timestamptz not null default now(),
  actualizado_por text
);

-- Los técnicos de config.js (si agregas uno nuevo, agrégalo también aquí)
insert into public.tecnicos_estado (nombre) values ('Mateo'), ('Oscar'), ('Esteban'), ('Santiago')
on conflict (nombre) do nothing;

alter table public.tecnicos_estado enable row level security;

drop policy if exists "ver disponibilidad"     on public.tecnicos_estado;
drop policy if exists "admin crea disponibilidad" on public.tecnicos_estado;
drop policy if exists "admin cambia disponibilidad" on public.tecnicos_estado;

-- Todos los que inician sesión la ven (para el formulario de crear ticket)
create policy "ver disponibilidad" on public.tecnicos_estado for select to authenticated using (true);
-- Solo administradores (los técnicos) la cambian
create policy "admin crea disponibilidad" on public.tecnicos_estado for insert
  with check (public.es_admin());
create policy "admin cambia disponibilidad" on public.tecnicos_estado for update
  using (public.es_admin()) with check (public.es_admin());

-- Guardar quién y cuándo hizo el cambio
create or replace function public.marcar_cambio_disponibilidad()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.actualizado_en := now();
  new.actualizado_por := (select nombre from public.perfiles where id = auth.uid());
  if new.disponible then new.nota := null; end if;
  return new;
end $$;

drop trigger if exists trg_cambio_disponibilidad on public.tecnicos_estado;
create trigger trg_cambio_disponibilidad before insert or update on public.tecnicos_estado
  for each row execute function public.marcar_cambio_disponibilidad();

-- No permitir asignar un ticket a un técnico ausente
create or replace function public.validar_tecnico_disponible()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_nota text;
begin
  if tg_op = 'INSERT' or new.asignado_a is distinct from old.asignado_a then
    select nota into v_nota from public.tecnicos_estado
     where nombre = new.asignado_a and disponible = false;
    if found then
      raise exception 'El técnico % está ausente. Asigna el ticket a otro técnico.',
        new.asignado_a;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_validar_tecnico_disponible on public.tickets;
create trigger trg_validar_tecnico_disponible before insert or update on public.tickets
  for each row execute function public.validar_tecnico_disponible();

-- Avisos en tiempo real (la lista de técnicos se actualiza sola en la página)
do $$
begin
  alter publication supabase_realtime add table public.tecnicos_estado;
exception when duplicate_object then null;
end $$;