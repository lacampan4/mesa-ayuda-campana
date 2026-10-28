-- ---------------------------------------------------------------------
drop policy if exists "ver reportes"        on public.reportes;
drop policy if exists "oea edita reportes"  on public.reportes;
drop policy if exists "oea borra reportes"  on public.reportes;

create policy "ver reportes" on public.reportes for select
  using (creado_por = auth.uid() or public.es_oea() or public.es_admin());
create policy "oea edita reportes" on public.reportes for update
  using (public.es_oea() or public.es_admin()) with check (public.es_oea() or public.es_admin());
create policy "oea borra reportes" on public.reportes for delete
  using (public.es_oea() or public.es_admin());

drop policy if exists "ver evidencias"       on storage.objects;
drop policy if exists "oea borra evidencias" on storage.objects;

create policy "ver evidencias" on storage.objects for select to authenticated
  using (bucket_id = 'evidencias' and (public.es_oea() or public.es_admin() or name like auth.uid()::text || '/%'));
create policy "oea borra evidencias" on storage.objects for delete to authenticated
  using (bucket_id = 'evidencias' and (public.es_oea() or public.es_admin()));

-- ---------------------------------------------------------------------
-- 2) PROYECTOS
-- ---------------------------------------------------------------------

-- Correos con acceso al módulo Proyectos  <<< para agregar/quitar, edita esta lista
create or replace function public.es_correo_proyectos(correo text)
returns boolean language sql immutable as $$
  select lower(trim(correo)) in (
    'sistemas@lacampana.co',
    'sistemasnogalescampana@gmail.com',
    'lilianaibanez@lacampana.co'

  );
$$;

-- ¿El usuario con sesión tiene acceso? (usa el correo guardado al registrarse)
create or replace function public.puede_ver_proyectos()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and public.es_correo_proyectos(email));
$$;
grant execute on function public.puede_ver_proyectos() to authenticated;

create table if not exists public.proyectos (
  id              bigint generated always as identity primary key,
  nombre          text not null check (char_length(nombre) between 3 and 150),
  descripcion     text check (char_length(descripcion) <= 5000),
  responsable     text,
  fecha_inicio    date,
  fecha_cierre    date,                       -- cierre objetivo
  creado_en       timestamptz not null default now(),
  creado_por      uuid default auth.uid(),
  actualizado_en  timestamptz not null default now()
);

create table if not exists public.proyecto_actividades (
  id              bigint generated always as identity primary key,
  proyecto_id     bigint not null references public.proyectos(id) on delete cascade,
  orden           integer not null default 0,
  actividad       text not null check (char_length(actividad) between 2 and 200),
  descripcion     text check (char_length(descripcion) <= 5000),
  estado          text not null default 'Pendiente' check (estado in ('Pendiente','En proceso','Realizado')),
  fecha_inicio    date,
  fecha_fin       date,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);

create or replace function public.tocar_actualizado()
returns trigger language plpgsql as $$
begin new.actualizado_en := now(); return new; end; $$;

drop trigger if exists proyectos_actualizado on public.proyectos;
create trigger proyectos_actualizado before update on public.proyectos
for each row execute function public.tocar_actualizado();
drop trigger if exists actividades_actualizado on public.proyecto_actividades;
create trigger actividades_actualizado before update on public.proyecto_actividades
for each row execute function public.tocar_actualizado();

alter table public.proyectos            enable row level security;
alter table public.proyecto_actividades enable row level security;

drop policy if exists "acceso proyectos"   on public.proyectos;
drop policy if exists "acceso actividades" on public.proyecto_actividades;
create policy "acceso proyectos" on public.proyectos for all
  using (public.puede_ver_proyectos()) with check (public.puede_ver_proyectos());
create policy "acceso actividades" on public.proyecto_actividades for all
  using (public.puede_ver_proyectos()) with check (public.puede_ver_proyectos());

-- ---------- Proyecto inicial: Integración SAP – Covinoc ----------
do $$
declare p bigint;
begin
  if not exists (select 1 from public.proyectos where nombre = 'Integración SAP – Covinoc') then
    insert into public.proyectos (nombre, descripcion, responsable)
    values ('Integración SAP – Covinoc',
            'Conectar SAP con la plataforma de Covinoc para avales, aplicación de pagos, exoneraciones y seguimiento del estado de las facturas.',
            'Sistemas')
    returning id into p;

    insert into public.proyecto_actividades (proyecto_id, orden, actividad, descripcion) values
    (p, 1, 'Avales',
     'Cuando una factura se genere con forma de pago Covinoc, SAP debe estar enlazado con Covinoc para que la factura viaje a la plataforma y se cargue el valor, el # de factura y la fecha de vencimiento.' || E'\n' ||
     'Una vez se genere el AVAL, SAP recupera el código y lo traslada a la entrega del pedido.'),
    (p, 2, 'Aplicaciones de pago',
     'La Campana realiza la aplicación de pagos totales o parciales de las facturas. SAP revisa estos pagos diariamente en horas de la mañana y traslada esta información a la plataforma de Covinoc.'),
    (p, 3, 'Exoneración parcial y total',
     'Una vez se validen los pagos y se traslade la información:' || E'\n' ||
     '• Exoneración parcial (abonos): el sistema debe identificar los abonos, aplicarlos y NO eliminar la factura de la plataforma de Covinoc.' || E'\n' ||
     '• Exoneración total: cuando la factura se cancela en su totalidad, Covinoc debe eliminarla de sus registros.'),
    (p, 4, 'Estado de las facturas',
     '• Aviso de no pago: al cumplir 15 días de vencimiento se debe actualizar el estado.' || E'\n' ||
     '• Reclamación: a los 60 días de vencimiento (15 + 45 días después del aviso de no pago) el estado debe pasar a Reclamado.');
  end if;
end $$;

notify pgrst, 'reload schema';
