/**
 * Utilidades de fechas para cálculos de plazos de entrega.
 *
 * Todas las fechas del proyecto son `YYYY-MM-DD` (columnas `date` de Postgres).
 * Se opera en UTC para que un cambio de horario (DST) no desplace el resultado
 * en un día, que es el error clásico al hacer aritmética con `Date` local.
 */

const MS_DIA = 86400000;

function aUtc(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

/** Días naturales entre dos fechas ISO (positivo si `hasta` es posterior). */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((aUtc(hasta) - aUtc(desde)) / MS_DIA);
}

/** Suma días naturales a una fecha ISO. */
export function sumarDias(iso: string, dias: number): string {
  return new Date(aUtc(iso) + dias * MS_DIA).toISOString().slice(0, 10);
}

/**
 * Suma días hábiles (lunes a viernes) a una fecha ISO.
 * No contempla festivos: el plazo de entrega pactado es comercial, no laboral.
 */
export function sumarDiasHabiles(iso: string, dias: number): string {
  let t = aUtc(iso);
  let quedan = Math.max(0, Math.round(dias));
  while (quedan > 0) {
    t += MS_DIA;
    const diaSemana = new Date(t).getUTCDay();
    if (diaSemana !== 0 && diaSemana !== 6) quedan -= 1;
  }
  return new Date(t).toISOString().slice(0, 10);
}

/**
 * Fecha de hoy en formato ISO, en la zona horaria del negocio (Europe/Madrid).
 *
 * El servidor de Vercel corre en UTC: entre las 00:00 y las 02:00 de Madrid,
 * `toISOString()` devuelve el día anterior y los plazos salían un día cortos.
 */
export function hoyISO(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Resta meses a una fecha ISO, ajustando el día al último del mes si hace falta. */
export function restarMeses(iso: string, meses: number): string {
  const [a, m, d] = iso.split('-').map(Number);
  const fecha = new Date(Date.UTC(a, m - 1 - meses, 1));
  const ultimoDia = new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth() + 1, 0)).getUTCDate();
  fecha.setUTCDate(Math.min(d, ultimoDia));
  return fecha.toISOString().slice(0, 10);
}

/** «Hoy» como Date a mediodía UTC: al pasarlo a ISO da la fecha de Madrid. */
export function hoyComoFecha(): Date {
  return new Date(`${hoyISO()}T12:00:00Z`);
}
