-- "Mi día": marcar lo que se va haciendo.
--
-- 1) Campos de fecha de cierre, para poder separar lo de hoy de lo de ayer.
-- 2) La política de agenda usaba auth_comercial_id() (un solo comercial); se pasa a
--    es_mi_comercial() para que quien lleva varias carteras pueda cerrar sus reuniones.
--
-- Idempotente.

alter table public.agenda add column if not exists completada_at timestamptz;
alter table public.clientes_alertas add column if not exists resuelta_at timestamptz;

drop policy if exists agenda_select on public.agenda;
create policy agenda_select on public.agenda for select using (
  public.auth_role() in ('admin', 'direccion', 'financiero', 'lectura')
  or (public.auth_role() = 'comercial' and public.es_mi_comercial(comercial_id))
);

drop policy if exists agenda_insert on public.agenda;
create policy agenda_insert on public.agenda for insert with check (
  public.auth_role() in ('admin', 'direccion')
  or (public.auth_role() = 'comercial' and public.es_mi_comercial(comercial_id))
);

drop policy if exists agenda_update on public.agenda;
create policy agenda_update on public.agenda for update using (
  public.auth_role() in ('admin', 'direccion')
  or (public.auth_role() = 'comercial' and public.es_mi_comercial(comercial_id))
) with check (
  public.auth_role() in ('admin', 'direccion')
  or (public.auth_role() = 'comercial' and public.es_mi_comercial(comercial_id))
);

drop policy if exists agenda_delete on public.agenda;
create policy agenda_delete on public.agenda for delete using (
  public.auth_role() in ('admin', 'direccion')
  or (public.auth_role() = 'comercial' and public.es_mi_comercial(comercial_id))
);
