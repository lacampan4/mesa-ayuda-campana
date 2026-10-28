alter table public.proyectos add column if not exists encargado text;

update public.proyectos set encargado = 'Santiago' where encargado is null;

create index if not exists proyectos_encargado_idx on public.proyectos (encargado);

notify pgrst, 'reload schema';
