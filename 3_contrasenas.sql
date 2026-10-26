-- =====================================================================
--  MESA DE AYUDA - LA CAMPANA
--  Permite que un ADMINISTRADOR asigne una contraseña nueva a un usuario
--  (pestaña "Usuarios" del módulo administrador).
--  Ejecuta TODO este archivo en Supabase > SQL Editor > Run (una sola vez).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

create or replace function public.admin_cambiar_clave(p_usuario uuid, p_clave text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.es_admin() then
    raise exception 'No autorizado: solo Sistemas puede cambiar contraseñas';
  end if;
  if p_clave is null or char_length(p_clave) < 6 then
    raise exception 'La contraseña debe tener mínimo 6 caracteres';
  end if;

  update auth.users
  set encrypted_password = extensions.crypt(p_clave, extensions.gen_salt('bf')),
      updated_at = now()
  where id = p_usuario;

  if not found then raise exception 'Usuario no encontrado'; end if;
end; $$;

-- Solo usuarios con sesión pueden llamarla (y adentro se valida que sea admin)
revoke execute on function public.admin_cambiar_clave(uuid, text) from public, anon;
grant execute on function public.admin_cambiar_clave(uuid, text) to authenticated;

notify pgrst, 'reload schema';
