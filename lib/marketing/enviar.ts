import nodemailer from 'nodemailer';
import { createServiceClient } from '@/lib/supabase/serviceRole';
import { renderizarEmail, type BloqueEmail } from '@/lib/marketing/bloques';
import { enlaceBaja } from '@/lib/marketing/firma';
import { enLotes, todasLasFilas, TAMANO_PAGINA } from '@/lib/datos/query';

const RESEND_BATCH = 'https://api.resend.com/emails/batch';
const RESEND_UNO = 'https://api.resend.com/emails';
const LOTE = 100;

type Proveedor = 'resend' | 'ses';

function proveedorActivo(): Proveedor {
  const elegido = (process.env.EMAIL_MARKETING_PROVIDER ?? '').toLowerCase();
  if (elegido === 'ses' || elegido === 'resend') return elegido;
  return process.env.SES_SMTP_HOST ? 'ses' : 'resend';
}

function transporteSes() {
  const host = process.env.SES_SMTP_HOST;
  const user = process.env.SES_SMTP_USER;
  const pass = process.env.SES_SMTP_PASS;
  if (!host || !user || !pass) return null;
  return nodemailer.createTransport({
    host,
    port: Number(process.env.SES_SMTP_PORT ?? '465'),
    secure: (process.env.SES_SMTP_PORT ?? '465') === '465',
    auth: { user, pass },
    pool: true,
    maxConnections: 4,
    maxMessages: 100,
  });
}

export type Segmento = {
  comerciales?: string[];
  estado?: string;
  provincia?: string | null;
  clientes?: string[];
};

export type ResultadoEnvio = { ok: boolean; enviados: number; fallidos: number; error?: string };

function parseRemitente(valor: string): string {
  return valor.includes('<') ? valor : `sfbathroom <${valor}>`;
}

export async function enviarCampana(opciones: {
  campanaId: string;
  segmento?: Segmento;
  prueba?: string | null;
  base: string;
  /** Permite reenviar una campaña ya enviada. Por defecto se bloquea. */
  reenvio?: boolean;
  /** El cron ya la ha marcado como «enviando» al reclamarla. */
  reclamada?: boolean;
}): Promise<ResultadoEnvio> {
  const proveedor = proveedorActivo();
  if (proveedor === 'resend' && !process.env.RESEND_API_KEY) {
    return { ok: false, enviados: 0, fallidos: 0, error: 'Falta RESEND_API_KEY.' };
  }
  const ses = proveedor === 'ses' ? transporteSes() : null;
  if (proveedor === 'ses' && !ses) {
    return { ok: false, enviados: 0, fallidos: 0, error: 'Faltan credenciales SMTP de Amazon SES.' };
  }

  const admin = createServiceClient();
  const { data: campana } = await admin
    .from('campanas_email')
    .select('id, empresa_id, nombre, asunto, remitente, bloques, segmento, estado')
    .eq('id', opciones.campanaId)
    .maybeSingle();

  if (!campana) return { ok: false, enviados: 0, fallidos: 0, error: 'Campaña no encontrada.' };

  const c = campana as {
    id: string;
    empresa_id: string;
    nombre: string;
    asunto: string;
    remitente: string;
    bloques: BloqueEmail[];
    segmento: Segmento;
    estado: string;
  };

  if (!c.asunto || (c.bloques ?? []).length === 0) {
    return { ok: false, enviados: 0, fallidos: 0, error: 'La campaña necesita asunto y al menos un bloque.' };
  }

  // Sin esto, pulsar «Enviar» dos veces (o dos ejecuciones del cron solapadas)
  // reenviaba la campaña entera al segmento.
  if (!opciones.prueba && !opciones.reenvio) {
    if (c.estado === 'enviando' && !opciones.reclamada) {
      return { ok: false, enviados: 0, fallidos: 0, error: 'Esta campaña se está enviando ahora mismo.' };
    }
    if (c.estado === 'enviada') {
      return { ok: false, enviados: 0, fallidos: 0, error: 'La campaña ya se envió. Confirma el reenvío para repetirla.' };
    }
  }

  const base = opciones.base.replace(/\/$/, '');
  const from = parseRemitente(c.remitente);

  if (opciones.prueba) {
    const html = renderizarEmail(c.bloques, enlaceBaja(opciones.prueba, base));
    if (ses) {
      try {
        await ses.sendMail({ from, to: opciones.prueba, subject: `[PRUEBA] ${c.asunto}`, html });
        return { ok: true, enviados: 1, fallidos: 0 };
      } catch (err) {
        return { ok: false, enviados: 0, fallidos: 0, error: (err as Error).message };
      }
    }
    const res = await fetch(RESEND_UNO, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [opciones.prueba],
        subject: `[PRUEBA] ${c.asunto}`,
        html,
        tags: [{ name: 'campana', value: c.id }],
      }),
    });
    if (!res.ok) return { ok: false, enviados: 0, fallidos: 0, error: await res.text() };
    return { ok: true, enviados: 1, fallidos: 0 };
  }

  const seg: Segmento = { ...(opciones.segmento ?? c.segmento ?? {}) };
  const elegidos = Array.isArray(seg.clientes) ? seg.clientes.filter(Boolean) : [];

  // Los filtros de cartera/estado/provincia se aplican SIEMPRE, también cuando se
  // eligen ids a mano: antes se ignoraban y se podía escribir a otra cartera.
  let consulta = admin.from('clientes').select('id, email').eq('empresa_id', c.empresa_id);
  if (elegidos.length > 0) consulta = consulta.in('id', elegidos);
  if (seg.comerciales && seg.comerciales.length > 0) consulta = consulta.in('comercial_id', seg.comerciales);
  if (seg.estado === 'activo' || seg.estado === 'inactivo') consulta = consulta.eq('estado', seg.estado);
  if (seg.provincia) consulta = consulta.ilike('provincia', `%${seg.provincia}%`);

  const lista = await todasLasFilas<{ id: string; email: string | null }>((desde) =>
    consulta.range(desde, desde + TAMANO_PAGINA - 1),
  );
  const ids = lista.map((x) => x.id);

  const contactos = await enLotes<{ cliente_id: string; email: string | null }>(
    (lote, desde) =>
      admin
        .from('clientes_contactos')
        .select('cliente_id, email')
        .in('cliente_id', lote)
        .not('email', 'is', null)
        .range(desde, desde + TAMANO_PAGINA - 1),
    ids,
  );

  const destinatarios = new Map<string, string | null>();
  for (const cl of lista) {
    if (cl.email && cl.email.includes('@')) destinatarios.set(cl.email.trim().toLowerCase(), cl.id);
  }
  for (const ct of (contactos ?? []) as { cliente_id: string; email: string | null }[]) {
    if (ct.email && ct.email.includes('@')) destinatarios.set(ct.email.trim().toLowerCase(), ct.cliente_id);
  }

  const bajas = await todasLasFilas<{ email: string }>((desde) =>
    admin.from('email_bajas').select('email').range(desde, desde + TAMANO_PAGINA - 1),
  );
  for (const b of bajas) destinatarios.delete(b.email.trim().toLowerCase());

  const emails = [...destinatarios.keys()];
  if (emails.length === 0) {
    return { ok: false, enviados: 0, fallidos: 0, error: 'El segmento no tiene destinatarios con email.' };
  }

  await admin.from('campanas_email').update({ estado: 'enviando', total: emails.length, segmento: seg }).eq('id', c.id);

  let enviados = 0;
  let fallidos = 0;

  // Si el proveedor revienta a mitad, la campaña se quedaba en 'enviando' para
  // siempre y el cron no la volvía a coger.
  try {
  for (let i = 0; i < emails.length; i += LOTE) {
    const trozo = emails.slice(i, i + LOTE);

    if (ses) {
      for (let j = 0; j < trozo.length; j += 10) {
        const grupo = trozo.slice(j, j + 10);
        const resultados = await Promise.allSettled(
          grupo.map((email) =>
            ses.sendMail({
              from,
              to: email,
              subject: c.asunto,
              html: renderizarEmail(c.bloques, enlaceBaja(email, base)),
            }),
          ),
        );
        const okEmails: string[] = [];
        for (let k = 0; k < grupo.length; k += 1) {
          if (resultados[k].status === 'fulfilled') okEmails.push(grupo[k]);
          else {
            const motivo = (resultados[k] as PromiseRejectedResult).reason;
            await admin.from('campana_envios').insert({
              campana_id: c.id,
              email: grupo[k],
              cliente_id: destinatarios.get(grupo[k]) ?? null,
              estado: 'error',
              error: String((motivo as Error)?.message ?? motivo).slice(0, 500),
            });
            fallidos += 1;
          }
        }
        if (okEmails.length > 0) {
          enviados += okEmails.length;
          await admin.from('campana_envios').insert(
            okEmails.map((email) => ({ campana_id: c.id, email, cliente_id: destinatarios.get(email) ?? null, estado: 'enviado' })),
          );
        }
      }
      continue;
    }

    const cuerpo = trozo.map((email) => ({
      from,
      to: [email],
      subject: c.asunto,
      html: renderizarEmail(c.bloques, enlaceBaja(email, base)),
      tags: [{ name: 'campana', value: c.id }],
    }));

    const res = await fetch(RESEND_BATCH, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });

    if (res.ok) {
      enviados += trozo.length;
      await admin.from('campana_envios').insert(
        trozo.map((email) => ({ campana_id: c.id, email, cliente_id: destinatarios.get(email) ?? null, estado: 'enviado' })),
      );
    } else {
      const texto = await res.text();
      fallidos += trozo.length;
      await admin.from('campana_envios').insert(
        trozo.map((email) => ({
          campana_id: c.id,
          email,
          cliente_id: destinatarios.get(email) ?? null,
          estado: 'error',
          error: texto.slice(0, 500),
        })),
      );
    }
  }

  await admin
    .from('campanas_email')
    .update({
      estado: fallidos === emails.length ? 'borrador' : 'enviada',
      enviados,
      fallidos,
      enviada_at: new Date().toISOString(),
      programada_para: null,
    })
    .eq('id', c.id);

  return { ok: true, enviados, fallidos };
  } catch (err) {
    const mensaje = (err as Error)?.message ?? 'Error inesperado al enviar.';
    await admin
      .from('campanas_email')
      .update({ estado: 'error', enviados, fallidos })
      .eq('id', c.id);
    return { ok: false, enviados, fallidos, error: mensaje };
  }
}
