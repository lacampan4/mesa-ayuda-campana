-- =====================================================================
--  MESA DE AYUDA - SOPORTE DE SISTEMAS (La Campana + Formacero)
--  Cada ticket indica a qué EMPRESA pertenece.
--  Los tickets que ya existen quedan como "La Campana".
--  Ejecuta TODO este archivo en Supabase (proyecto de LA CAMPANA) > SQL Editor > Run.
-- =====================================================================

alter table public.tickets add column if not exists empresa text not null default 'La Campana';

do $$ begin
  alter table public.tickets add constraint tickets_empresa_check
    check (empresa in ('La Campana', 'Formacero'));
exception when duplicate_object then null; end $$;

create index if not exists tickets_empresa_idx on public.tickets (empresa);

notify pgrst, 'reload schema';
