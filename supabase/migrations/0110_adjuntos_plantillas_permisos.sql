-- Dos agujeros de permisos detectados en la revisión.
--
-- 1) Los adjuntos de reuniones vivían en un bucket privado cuyas políticas solo
--    pedían «estar autenticado»: cualquier comercial podía listar, descargar y
--    borrar los adjuntos de otro. El objeto se guarda como `<agenda_id>/<archivo>`,
--    así que se acota por el dueño de esa reunión.
-- 2) Las plantillas de email eran de todos: cualquier comercial editaba o borraba
--    las de las tres empresas. Se deja leerlas a todos, pero editar solo las suyas
--    (o ser admin/dirección).
--
-- Idempotente.

-- ---------- 1. Adjuntos de agenda ----------

drop policy if exists agenda_adjuntos_select on storage.objects;
create policy agenda_adjuntos_select on storage.objects for select using (
  bucket_id = 'agenda-adjuntos'
  and exists (
    select 1 from public.agenda a
    where a.id::text = (storage.foldername(objects.name))[1]
      and (
        public.auth_role() in ('admin', 'direccion', 'financiero', 'lectura')
        or (public.auth_role() = 'comercial' and public.es_mi_comercial(a.comercial_id))
      )
  )
);

drop policy if exists agenda_adjuntos_insert on storage.objects;
create policy agenda_adjuntos_insert on storage.objects for insert with check (
  bucket_id = 'agenda-adjuntos'
  and exists (
    select 1 from public.agenda a
    where a.id::text = (storage.foldername(objects.name))[1]
      and (
        public.auth_role() in ('admin', 'direccion')
        or (public.auth_role() = 'comercial' and public.es_mi_comercial(a.comercial_id))
      )
  )
);

drop policy if exists agenda_adjuntos_delete on storage.objects;
create policy agenda_adjuntos_delete on storage.objects for delete using (
  bucket_id = 'agenda-adjuntos'
  and exists (
    select 1 from public.agenda a
    where a.id::text = (storage.foldername(objects.name))[1]
      and (
        public.auth_role() in ('admin', 'direccion')
        or (public.auth_role() = 'comercial' and public.es_mi_comercial(a.comercial_id))
      )
  )
);

-- ---------- 2. Plantillas de email ----------

drop policy if exists plantillas_email_all on public.plantillas_email;

drop policy if exists plantillas_email_select on public.plantillas_email;
create policy plantillas_email_select on public.plantillas_email for select using (
  public.auth_role() in ('admin', 'direccion', 'comercial')
);

drop policy if exists plantillas_email_insert on public.plantillas_email;
create policy plantillas_email_insert on public.plantillas_email for insert with check (
  public.auth_role() in ('admin', 'direccion')
  or (public.auth_role() = 'comercial' and creado_por = auth.uid())
);

drop policy if exists plantillas_email_update on public.plantillas_email;
create policy plantillas_email_update on public.plantillas_email for update using (
  public.auth_role() in ('admin', 'direccion')
  or (public.auth_role() = 'comercial' and creado_por = auth.uid())
) with check (
  public.auth_role() in ('admin', 'direccion')
  or (public.auth_role() = 'comercial' and creado_por = auth.uid())
);

drop policy if exists plantillas_email_delete on public.plantillas_email;
create policy plantillas_email_delete on public.plantillas_email for delete using (
  public.auth_role() in ('admin', 'direccion')
  or (public.auth_role() = 'comercial' and creado_por = auth.uid())
);
