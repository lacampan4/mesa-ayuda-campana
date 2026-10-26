alter table public.reportes add column if not exists tipo_abuso text;
alter table public.reportes add column if not exists criticidad text;

do $$ begin
  alter table public.reportes add constraint reportes_tipo_abuso_check
    check (tipo_abuso in ('Físico', 'Virtual'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.reportes add constraint reportes_criticidad_check
    check (criticidad in ('Alta', 'Media', 'Baja'));
exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';
