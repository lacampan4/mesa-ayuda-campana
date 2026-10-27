alter table public.tickets add column if not exists adjunto_path   text;
alter table public.tickets add column if not exists adjunto_nombre text;

-- Un usuario solo puede adjuntar archivos de su propia carpeta
create or replace function public.validar_adjunto_ticket()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.adjunto_path is not null and new.adjunto_path not like auth.uid()::text || '/%' then
    new.adjunto_path := null; new.adjunto_nombre := null;
  end if;
  return new;
end; $$;

drop trigger if exists adjunto_ticket on public.tickets;
create trigger adjunto_ticket before insert on public.tickets
for each row execute function public.validar_adjunto_ticket();

-- Carpeta PRIVADA para los adjuntos (máximo 10 MB por archivo)
insert into storage.buckets (id, name, public, file_size_limit)
values ('adjuntos', 'adjuntos', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;

drop policy if exists "ver adjuntos"   on storage.objects;
drop policy if exists "subir adjuntos" on storage.objects;
drop policy if exists "borrar adjuntos" on storage.objects;

create policy "ver adjuntos" on storage.objects for select to authenticated
  using (bucket_id = 'adjuntos' and (public.es_admin() or name like auth.uid()::text || '/%'));
create policy "subir adjuntos" on storage.objects for insert to authenticated
  with check (bucket_id = 'adjuntos' and name like auth.uid()::text || '/%');
create policy "borrar adjuntos" on storage.objects for delete to authenticated
  using (bucket_id = 'adjuntos' and public.es_admin());

notify pgrst, 'reload schema';
