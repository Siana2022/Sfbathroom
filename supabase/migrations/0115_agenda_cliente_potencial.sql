-- Reuniones con clientes que todavía no existen en A3ERP.
--
-- `cliente_id` se queda nulo y el nombre libre va en `cliente_potencial`. Cuando el
-- cliente se cree, se edita la reunión y se le asigna el cliente real.
--
-- Idempotente.

alter table public.agenda
  add column if not exists cliente_potencial text;
