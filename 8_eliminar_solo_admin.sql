drop policy if exists "admin elimina" on public.tickets;
create policy "admin elimina" on public.tickets for delete
  using (public.es_admin());

-- Reportes OEA (antes también podía borrar el rol OEA; ahora solo admin)
drop policy if exists "oea borra reportes"   on public.reportes;
drop policy if exists "admin borra reportes" on public.reportes;
create policy "admin borra reportes" on public.reportes for delete
  using (public.es_admin());

-- Archivos de evidencia OEA
drop policy if exists "oea borra evidencias"   on storage.objects;
drop policy if exists "admin borra evidencias" on storage.objects;
create policy "admin borra evidencias" on storage.objects for delete to authenticated
  using (bucket_id = 'evidencias' and public.es_admin());

-- Archivos adjuntos de tickets
drop policy if exists "borrar adjuntos" on storage.objects;
create policy "borrar adjuntos" on storage.objects for delete to authenticated
  using (bucket_id = 'adjuntos' and public.es_admin());

notify pgrst, 'reload schema';
