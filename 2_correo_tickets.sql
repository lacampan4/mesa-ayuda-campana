-- =====================================================================
--  MESA DE AYUDA - LA CAMPANA
--  CORREO AUTOMÁTICO: cada ticket nuevo llega a sistemas@lacampana.co
--
--  ANTES de ejecutar este archivo:
--   1. Crea una cuenta gratis en https://resend.com USANDO el correo
--      sistemas@lacampana.co (sin dominio propio, Resend solo deja enviar
--      al correo con el que creaste la cuenta).
--   2. En Resend > API Keys > Create API Key (permiso "Sending access").
--      Copia la llave (empieza por re_...).
--   3. Pega la llave abajo donde dice 're_PEGA_AQUI_TU_LLAVE' y ejecuta
--      TODO este archivo en Supabase > SQL Editor > Run.
-- =====================================================================

-- Extensión para que la base de datos pueda hacer peticiones web
create extension if not exists pg_net;

-- Guardar la llave de Resend cifrada (Vault), así no queda visible en la página
do $$
begin
  if exists (select 1 from vault.secrets where name = 'resend_api_key') then
    perform vault.update_secret(
      (select id from vault.secrets where name = 'resend_api_key'),
      're_GSfH1YSC_G8kzMSGLPhm84YbenmoRoMa9');
  else
    perform vault.create_secret('re_GSfH1YSC_G8kzMSGLPhm84YbenmoRoMa9', 'resend_api_key');
  end if;
end $$;

-- Escapar texto para HTML (evita que un ticket meta código en el correo)
create or replace function public.html_seguro(t text)
returns text language sql immutable as $$
  select replace(replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), E'\n', '<br>');
$$;

-- Función que arma y envía el correo
create or replace function public.enviar_correo_ticket()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  -- ====== CONFIGURA AQUÍ ======
  correo_destino text := 'sistemas@lacampana.co';
  link_pagina    text := 'https://mesa-ayuda-campana.onrender.com';   -- tu link de Render/Vercel
  -- ============================
  llave   text;
  color   text;
  html    text;
begin
  select decrypted_secret into llave from vault.decrypted_secrets where name = 'resend_api_key';
  if llave is null or llave like 're_PEGA%' then return new; end if;  -- sin llave: no envía, pero el ticket sí se guarda

  color := case new.prioridad when 'Crítica' then '#e2231a' when 'Alta' then '#e67e22'
                              when 'Media' then '#d4a017' else '#25b05a' end;

  html :=
    '<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #ddd;border-radius:10px;overflow:hidden">'
    || '<div style="background:#e2231a;color:#fff;padding:18px 22px"><h2 style="margin:0">Nuevo ticket #' || new.id || '</h2>'
    || '<div style="font-size:14px">Mesa de Ayuda · La Campana</div></div>'
    || '<div style="padding:22px">'
    || '<h3 style="margin-top:0">' || html_seguro(new.asunto) || '</h3>'
    || '<table style="width:100%;border-collapse:collapse;font-size:14px">'
    || '<tr><td style="padding:6px 0;color:#666;width:140px">Solicitante</td><td><b>' || html_seguro(new.solicitante) || '</b></td></tr>'
    || '<tr><td style="padding:6px 0;color:#666">Correo</td><td>' || html_seguro(new.email) || '</td></tr>'
    || '<tr><td style="padding:6px 0;color:#666">Sede</td><td>' || html_seguro(new.sede) || '</td></tr>'
    || '<tr><td style="padding:6px 0;color:#666">Fecha y hora</td><td>' || to_char(new.creado_en at time zone 'America/Bogota', 'DD/MM/YYYY HH12:MI AM') || '</td></tr>'
    || '<tr><td style="padding:6px 0;color:#666">Tipo</td><td>' || html_seguro(new.tipo) || '</td></tr>'
    || '<tr><td style="padding:6px 0;color:#666">Prioridad</td><td><span style="background:' || color || ';color:#fff;padding:3px 10px;border-radius:12px;font-weight:bold">' || html_seguro(new.prioridad) || '</span></td></tr>'
    || '<tr><td style="padding:6px 0;color:#666">Asignado a</td><td><b>' || html_seguro(new.asignado_a) || '</b></td></tr>'
    || '</table>'
    || '<div style="background:#f4f4f4;border-radius:8px;padding:14px;margin:18px 0;font-size:14px">' || html_seguro(new.descripcion) || '</div>'
    || '<a href="' || link_pagina || '" style="display:inline-block;background:#e2231a;color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold">Abrir mesa de ayuda</a>'
    || '</div></div>';

  perform net.http_post(
    url     := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || llave),
    body    := jsonb_build_object(
      'from',     'Mesa de Ayuda La Campana <onboarding@resend.dev>',
      'to',       jsonb_build_array(correo_destino),
      'reply_to', new.email,
      'subject',  '[Ticket #' || new.id || '] ' || new.prioridad || ' · ' || new.asunto || ' · ' || coalesce(new.sede, ''),
      'html',     html
    )
  );
  return new;
exception when others then
  return new;  -- si el correo falla, el ticket se guarda igual
end; $$;

-- Disparar el correo cada vez que se crea un ticket
drop trigger if exists correo_ticket_nuevo on public.tickets;
create trigger correo_ticket_nuevo after insert on public.tickets
for each row execute function public.enviar_correo_ticket();

-- =====================================================================
--  ¿No llega el correo? Revisa la respuesta de Resend con:
--    select id, status_code, content, created from net._http_response order by created desc limit 5;
-- =====================================================================
