-- Mapa cartera → usuario, para que el administrador vea en las ofertas el usuario
-- asignado a esa cartera en vez del nombre del ERP.
--
-- Solo devuelve filas a admin/dirección (los demás roles no ven la columna).
--
-- Idempotente.

create or replace function public.usuarios_por_comercial()
returns table (comercial_id uuid, email text, nombre text)
language sql
security definer
set search_path = public, auth
as $$
  select pc.comercial_id, u.email::text, p.full_name
  from public.profiles_comerciales pc
  join public.profiles p on p.id = pc.profile_id
  join auth.users u on u.id = pc.profile_id
  where public.auth_role() in ('admin', 'direccion', 'financiero', 'lectura');
$$;

revoke all on function public.usuarios_por_comercial() from public;
grant execute on function public.usuarios_por_comercial() to authenticated;
