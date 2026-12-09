-- El comercial no trabaja «por empresa»: habla con todos los clientes. Una reunión
-- con un cliente potencial no tiene empresa todavía, así que la columna pasa a
-- admitir nulo. El acceso sigue limitado por comercial (RLS), no por empresa.
--
-- Idempotente.

alter table public.agenda
  alter column empresa_id drop not null;
