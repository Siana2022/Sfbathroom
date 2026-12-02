-- El estado `programada` faltaba en el CHECK de campanas_email.
--
-- La 0088 guarda `estado = 'programada'` al programar, pero el CHECK de la 0085
-- solo admite borrador/enviando/enviada/cancelada: programar fallaba siempre con
-- 23514. Se añaden también 'programada' y 'error' (fallo de envío).
--
-- Idempotente.

alter table public.campanas_email drop constraint if exists campanas_email_estado_check;
alter table public.campanas_email
  add constraint campanas_email_estado_check
  check (estado in ('borrador', 'programada', 'enviando', 'enviada', 'cancelada', 'error'));
