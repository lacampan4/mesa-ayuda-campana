-- ¿La persona con sesión es de Formacero? (según la sede con que se registró)
create or replace function public.es_formacero()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and sede ilike '%formacero%');
$$;

-- ---------- Reportes OEA ----------
drop policy if exists "ver reportes"         on public.reportes;
drop policy if exists "crear reportes"       on public.reportes;
drop policy if exists "oea edita reportes"   on public.reportes;
drop policy if exists "admin edita reportes" on public.reportes;
drop policy if exists "admin borra reportes" on public.reportes;
drop policy if exists "oea borra reportes"   on public.reportes;

create policy "ver reportes" on public.reportes for select
  using (creado_por = auth.uid() or public.es_admin() or public.es_oea());
create policy "crear reportes" on public.reportes for insert
  with check (creado_por = auth.uid() and not public.es_formacero());
create policy "admin edita reportes" on public.reportes for update
  using (public.es_admin()) with check (public.es_admin());
create policy "admin borra reportes" on public.reportes for delete
  using (public.es_admin());

-- ---------- Evidencias OEA (archivos) ----------
drop policy if exists "ver evidencias"         on storage.objects;
drop policy if exists "subir evidencias"       on storage.objects;
drop policy if exists "oea borra evidencias"   on storage.objects;
drop policy if exists "admin borra evidencias" on storage.objects;

create policy "ver evidencias" on storage.objects for select to authenticated
  using (bucket_id = 'evidencias' and (public.es_admin() or public.es_oea() or name like auth.uid()::text || '/%'));
create policy "subir evidencias" on storage.objects for insert to authenticated
  with check (bucket_id = 'evidencias' and name like auth.uid()::text || '/%' and not public.es_formacero());
create policy "admin borra evidencias" on storage.objects for delete to authenticated
  using (bucket_id = 'evidencias' and public.es_admin());

-- ---------- Proyectos: solo administradores ----------
create or replace function public.puede_ver_proyectos()
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_admin();
$$;

notify pgrst, 'reload schema';
