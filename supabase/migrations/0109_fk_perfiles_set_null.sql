-- Al borrar un usuario, Supabase borra su fila de auth.users y, en cascada, su
-- perfil. Si alguna tabla apunta a profiles(id) sin ON DELETE, el borrado falla
-- con «Database error deleting user».
--
-- La 0108 (reclamaciones.creado_por) es el caso que lo destapó. Esto lo arregla
-- para cualquier tabla, presente o futura: las claves hacia profiles que no
-- tengan acción pasan a ON DELETE SET NULL (o CASCADE si la columna es NOT NULL).
--
-- Idempotente.

do $$
declare
  r record;
  columnas text;
  hay_not_null boolean;
begin
  for r in
    select c.oid,
           c.conname,
           c.conrelid::regclass as tabla,
           (
             select string_agg(quote_ident(a.attname), ', ')
             from unnest(c.conkey) as k
             join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k
           ) as cols,
           (
             select bool_or(a.attnotnull)
             from unnest(c.conkey) as k
             join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k
           ) as not_null
    from pg_constraint c
    where c.contype = 'f'
      and c.confrelid = 'public.profiles'::regclass
      and c.confdeltype in ('a', 'r')   -- 'a' = NO ACTION, 'r' = RESTRICT
  loop
    columnas := r.cols;
    hay_not_null := coalesce(r.not_null, false);
    execute format('alter table %s drop constraint %I', r.tabla, r.conname);
    if hay_not_null then
      execute format(
        'alter table %s add constraint %I foreign key (%s) references public.profiles(id) on delete cascade',
        r.tabla, r.conname, columnas);
    else
      execute format(
        'alter table %s add constraint %I foreign key (%s) references public.profiles(id) on delete set null',
        r.tabla, r.conname, columnas);
    end if;
    raise notice 'Ajustada % en %', r.conname, r.tabla;
  end loop;
end $$;


-- La misma pasada para las claves que apuntan directamente a auth.users
-- (preferencias, notificaciones, KPIs personalizados, alertas asignadas).
do $$
declare
  r record;
  columnas text;
  hay_not_null boolean;
begin
  for r in
    select c.oid,
           c.conname,
           c.conrelid::regclass as tabla,
           (
             select string_agg(quote_ident(a.attname), ', ')
             from unnest(c.conkey) as k
             join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k
           ) as cols,
           (
             select bool_or(a.attnotnull)
             from unnest(c.conkey) as k
             join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k
           ) as not_null
    from pg_constraint c
    where c.contype = 'f'
      and c.confrelid = 'auth.users'::regclass
      and c.confdeltype in ('a', 'r')
  loop
    columnas := r.cols;
    hay_not_null := coalesce(r.not_null, false);
    execute format('alter table %s drop constraint %I', r.tabla, r.conname);
    if hay_not_null then
      execute format(
        'alter table %s add constraint %I foreign key (%s) references auth.users(id) on delete cascade',
        r.tabla, r.conname, columnas);
    else
      execute format(
        'alter table %s add constraint %I foreign key (%s) references auth.users(id) on delete set null',
        r.tabla, r.conname, columnas);
    end if;
    raise notice 'Ajustada % en % (auth.users)', r.conname, r.tabla;
  end loop;
end $$;
