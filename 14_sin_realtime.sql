-- La app ya no usa Realtime (gastaba casi toda la cuota de egress del plan gratis).
-- Quitar las tablas de la publicación para que las pestañas viejas abiertas dejen de recibir cambios.
alter publication supabase_realtime drop table public.tickets, public.tecnicos_estado;
