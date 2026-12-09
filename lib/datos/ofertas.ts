import { createClient } from '@/lib/supabase/server';
import { getUsuario } from '@/lib/datos/role';
import { memo, memoDiario } from '@/lib/perf/memo';
import { todasLasFilas } from '@/lib/datos/query';

export type OfertaFila = {
  id: string;
  numero: string | null;
  serie: string | null;
  fecha: string | null;
  caducidad: string | null;
  estado: string | null;
  situacion: string | null;
  base: number | null;
  total: number | null;
  totalDocumento: number | null;
  moneda: string | null;
  codigoCliente: string | null;
  nombreCliente: string | null;
  comercial: string | null;
};

export type TonoEstado = 'ok' | 'aviso' | 'critico' | 'neutro';

export type EstadoOferta = {
  /** Etiqueta legible para la tabla. */
  texto: string;
  tono: TonoEstado;
  /** Si va al desplegable de cerradas. */
  cerrada: boolean;
};

/**
 * Traduce los códigos de A3ERP (vistos en producción):
 *
 *   estado:    AC aceptada · PA pendiente · RE rechazada
 *   situacion: SERVIDO (totalmente/parcial/con anulaciones) ·
 *              PENDIENTE (parcial/con anulaciones) · ANULADO
 */
export function estadoOferta(o: { estado: string | null; situacion: string | null }): EstadoOferta {
  const est = (o.estado ?? '').trim().toUpperCase();
  const sit = (o.situacion ?? '').trim().toUpperCase();

  if (est === 'RE' || sit.includes('RECHAZ')) {
    return { texto: 'Rechazada', tono: 'critico', cerrada: true };
  }
  if (sit.includes('ANULAD')) {
    return { texto: 'Anulada', tono: 'neutro', cerrada: true };
  }
  if (sit.includes('SERVID')) {
    return {
      texto: sit.includes('CON ANULACIONES') ? 'Servida con anulaciones' : 'Servida',
      tono: 'ok',
      cerrada: true,
    };
  }
  if (sit.includes('PARCIAL')) {
    return { texto: 'Pendiente parcial', tono: 'aviso', cerrada: false };
  }
  if (est === 'AC') {
    return { texto: 'Aceptada, sin servir', tono: 'ok', cerrada: false };
  }
  return { texto: 'Pendiente', tono: 'aviso', cerrada: false };
}

export type OfertasResumen = {
  pendiente: { n: number; importe: number };
  aceptada: { n: number; importe: number };
  servida: { n: number; importe: number };
  rechazada: { n: number; importe: number };
  anulada: { n: number; importe: number };
};

const CERO = { n: 0, importe: 0 };

/** Totales del año por grupo, calculados en Postgres (no descarga las ofertas). */
export async function getOfertasResumen(
  anio: number,
  codigos?: string[],
  comercialId?: string,
): Promise<OfertasResumen> {
  const usuario = await getUsuario();
  const clave = `ofertas-resumen:${usuario?.id ?? 'anon'}:${anio}:${[...(codigos ?? [])].sort().join(',')}:${comercialId ?? 'all'}`;
  // La ingesta de ofertas corre cada 30 min: mismo TTL que el listado.
  return memo(clave, () => calcularOfertasResumen(anio, codigos, comercialId), 30 * 60 * 1000);
}

async function calcularOfertasResumen(
  anio: number,
  codigos?: string[],
  comercialId?: string,
): Promise<OfertasResumen> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc('ofertas_resumen', {
    p_anio: anio,
    p_codigos: codigos && codigos.length > 0 ? codigos : null,
    p_comercial: comercialId ?? null,
  });

  // Plan B: si la migración 0113 aún no está aplicada, se cuenta en Node.
  if (error || !data) return resumenEnNode(anio, codigos, comercialId);

  const r = (data ?? {}) as Partial<Record<keyof OfertasResumen, { n: number; importe: number }>>;
  return {
    pendiente: r.pendiente ?? CERO,
    aceptada: r.aceptada ?? CERO,
    servida: r.servida ?? CERO,
    rechazada: r.rechazada ?? CERO,
    anulada: r.anulada ?? CERO,
  };
}

export type OfertasPanel = {
  filas: OfertaFila[];
  base: number;
  total: number;
  totalDocumento: number;
};

/**
 * Ofertas del ejercicio, acotadas por RLS, por las empresas indicadas
 * (`codigos`) y por comercial. Si no se pasan, las visibles por el rol.
 */
export async function getOfertas(
  anio: number,
  codigos?: string[],
  comercialId?: string,
  desdeFecha?: string,
): Promise<OfertasPanel> {
  const usuario = await getUsuario();
  const clave = `ofertas:${usuario?.id ?? 'anon'}:${anio}:${[...(codigos ?? [])].sort().join(',')}:${comercialId ?? 'all'}:${desdeFecha ?? 'todo'}`;
  // El administrador ve la columna Comercial y le interesa agrupado; el comercial, por fecha.
  const agruparPorComercial = usuario?.rol !== 'comercial';
  return memo(clave, () => calcularOfertas(anio, codigos, comercialId, desdeFecha, agruparPorComercial), 30 * 60 * 1000);
}

async function calcularOfertas(
  anio: number,
  codigos?: string[],
  comercialId?: string,
  desdeFecha?: string,
  agruparPorComercial = true,
): Promise<OfertasPanel> {
  const supabase = createClient();

  let idsEmpresa: string[] | null = null;
  if (codigos && codigos.length > 0) {
    const { data: empresas } = await supabase.from('empresas').select('id, codigo').in('codigo', codigos);
    idsEmpresa = ((empresas ?? []) as { id: string }[]).map((e) => e.id);
    if (idsEmpresa.length === 0) {
      return { filas: [], base: 0, total: 0, totalDocumento: 0 };
    }
  }

  const filas = await todasLasFilas<{
    id: string;
    numero: string | null;
    serie: string | null;
    fecha: string | null;
    caducidad: string | null;
    estado: string | null;
    situacion: string | null;
    base: number | null;
    total: number | null;
    total_documento: number | null;
    moneda: string | null;
    codigo_cliente: string | null;
    nombre_cliente: string | null;
    comercial_id: string | null;
  }>((desde) => {
    let q = supabase
      .from('ofertas')
      .select(
        'id, numero, serie, fecha, caducidad, estado, situacion, base, total, total_documento, moneda, codigo_cliente, nombre_cliente, comercial_id',
      )
      .gte('fecha', desdeFecha ?? `${anio}-01-01`)
      .lte('fecha', `${anio}-12-31`);
    if (idsEmpresa) q = q.in('empresa_id', idsEmpresa);
    if (comercialId) {
      const ids = comercialId.split(',').map((x) => x.trim()).filter(Boolean);
      q = ids.length > 1 ? q.in('comercial_id', ids) : q.eq('comercial_id', ids[0]);
    }
    return q.order('fecha', { ascending: false }).range(desde, desde + 999);
  });


  const idsComercial = [...new Set(filas.map((f) => f.comercial_id).filter((x): x is string => Boolean(x)))];
  const nombres = new Map<string, string>();
  if (idsComercial.length > 0) {
    const { data } = await supabase.from('comerciales').select('id, nombre').in('id', idsComercial);
    for (const c of (data ?? []) as { id: string; nombre: string | null }[]) {
      nombres.set(c.id, c.nombre ?? '—');
    }

    // Para el administrador: si la cartera tiene usuario asignado, se muestra el usuario.
    const { data: usuarios, error: errUsuarios } = await supabase.rpc('usuarios_por_comercial');
    if (!errUsuarios && usuarios) {
      for (const u of usuarios as { comercial_id: string; email: string | null; nombre: string | null }[]) {
        if (!idsComercial.includes(u.comercial_id)) continue;
        nombres.set(u.comercial_id, u.email || u.nombre || nombres.get(u.comercial_id) || '—');
      }
    }
  }

  const salida: OfertaFila[] = filas.map((f) => ({
    id: f.id,
    numero: f.numero,
    serie: f.serie,
    fecha: f.fecha,
    caducidad: f.caducidad,
    estado: f.estado,
    situacion: f.situacion,
    base: f.base,
    total: f.total,
    totalDocumento: f.total_documento,
    moneda: f.moneda,
    codigoCliente: f.codigo_cliente,
    nombreCliente: f.nombre_cliente,
    comercial: f.comercial_id ? nombres.get(f.comercial_id) ?? null : null,
  }));

  // Administrador: agrupadas por comercial. Comercial: solo por fecha, porque ve
  // ofertas de sus clientes hechas por otros y el grupo le descoloca.
  salida.sort((a, b) => {
    if (agruparPorComercial) {
      const ca = a.comercial ?? 'zzz';
      const cb = b.comercial ?? 'zzz';
      if (ca !== cb) return ca.localeCompare(cb, 'es');
    }
    return (b.fecha ?? '').localeCompare(a.fecha ?? '');
  });

  return {
    filas: salida,
    base: salida.reduce((s, f) => s + (f.base ?? 0), 0),
    total: salida.reduce((s, f) => s + (f.total ?? 0), 0),
    totalDocumento: salida.reduce((s, f) => s + (f.totalDocumento ?? 0), 0),
  };
}

export type OfertaDetalle = {
  oferta: OfertaFila;
  lineas: {
    id: number;
    numeroLinea: number | null;
    codigoArticulo: string | null;
    descripcion: string | null;
    cantidad: number | null;
    precio: number | null;
    descuento: number | null;
    base: number | null;
    importe: number | null;
  }[];
};

/** Detalle de una oferta con sus líneas. La RLS decide si se puede ver. */
export async function getOferta(id: string): Promise<OfertaDetalle | null> {
  const supabase = createClient();
  const { data: o } = await supabase
    .from('ofertas')
    .select(
      'id, numero, serie, fecha, caducidad, estado, situacion, base, total, total_documento, moneda, codigo_cliente, nombre_cliente, comercial_id, empresa_id',
    )
    .eq('id', id)
    .maybeSingle();

  if (!o) return null;

  const fila = o as unknown as {
    id: string;
    numero: string | null;
    serie: string | null;
    fecha: string | null;
    caducidad: string | null;
    estado: string | null;
    situacion: string | null;
    base: number | null;
    total: number | null;
    total_documento: number | null;
    moneda: string | null;
    codigo_cliente: string | null;
    nombre_cliente: string | null;
    comercial_id: string | null;
  };

  let comercial: string | null = null;
  if (fila.comercial_id) {
    const { data } = await supabase.from('comerciales').select('nombre').eq('id', fila.comercial_id).maybeSingle();
    comercial = (data as { nombre: string | null } | null)?.nombre ?? null;
  }

  const { data: lineas } = await supabase
    .from('oferta_lineas')
    .select('id, numero_linea, codigo_articulo, descripcion, cantidad, precio, descuento, base, importe')
    .eq('oferta_id', id)
    .order('numero_linea', { ascending: true });

  return {
    oferta: {
      id: fila.id,
      numero: fila.numero,
      serie: fila.serie,
      fecha: fila.fecha,
      caducidad: fila.caducidad,
      estado: fila.estado,
      situacion: fila.situacion,
      base: fila.base,
      total: fila.total,
      totalDocumento: fila.total_documento,
      moneda: fila.moneda,
      codigoCliente: fila.codigo_cliente,
      nombreCliente: fila.nombre_cliente,
      comercial,
    },
    lineas: ((lineas ?? []) as {
      id: number;
      numero_linea: number | null;
      codigo_articulo: string | null;
      descripcion: string | null;
      cantidad: number | null;
      precio: number | null;
      descuento: number | null;
      base: number | null;
      importe: number | null;
    }[]).map((l) => ({
      id: l.id,
      numeroLinea: l.numero_linea,
      codigoArticulo: l.codigo_articulo,
      descripcion: l.descripcion,
      cantidad: l.cantidad,
      precio: l.precio,
      descuento: l.descuento,
      base: l.base,
      importe: l.importe,
    })),
  };
}



/** Comerciales con ofertas visibles, para el filtro del administrador. */
export async function getComercialesOfertas(codigos?: string[]): Promise<{ id: string; nombre: string }[]> {
  const usuario = await getUsuario();
  const clave = `ofertas-comerciales:${usuario?.id ?? 'anon'}:${[...(codigos ?? [])].sort().join(',')}`;
  return memoDiario(clave, () => leerComercialesOfertas(codigos));
}

async function leerComercialesOfertas(codigos?: string[]): Promise<{ id: string; nombre: string }[]> {
  const supabase = createClient();
  let q = supabase.from('comerciales').select('id, nombre, empresa_id');
  if (codigos && codigos.length > 0) {
    const { data: empresas } = await supabase.from('empresas').select('id').in('codigo', codigos);
    const ids = ((empresas ?? []) as { id: string }[]).map((e) => e.id);
    if (ids.length === 0) return [];
    q = q.in('empresa_id', ids);
  }
  const { data } = await q.order('nombre', { ascending: true });
  const filas = (data ?? []) as { id: string; nombre: string | null }[];

  // Si la cartera tiene usuario asignado, el desplegable enseña el usuario (como la
  // columna). Un usuario con varias carteras aparece una sola vez, con todos sus ids.
  const usuarioPorCartera = new Map<string, string>();
  const { data: usuarios, error } = await supabase.rpc('usuarios_por_comercial');
  if (!error && usuarios) {
    for (const u of usuarios as { comercial_id: string; email: string | null; nombre: string | null }[]) {
      usuarioPorCartera.set(u.comercial_id, u.email || u.nombre || '');
    }
  }

  const grupos = new Map<string, string[]>();
  for (const c of filas) {
    const etiqueta = usuarioPorCartera.get(c.id) || c.nombre || '—';
    const ids = grupos.get(etiqueta) ?? [];
    ids.push(c.id);
    grupos.set(etiqueta, ids);
  }

  return [...grupos.entries()]
    .map(([nombre, ids]) => ({ id: ids.join(','), nombre }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}


/** Cálculo de respaldo (más lento) para cuando falta la RPC `ofertas_resumen`. */
async function resumenEnNode(
  anio: number,
  codigos?: string[],
  comercialId?: string,
): Promise<OfertasResumen> {
  const supabase = createClient();

  let idsEmpresa: string[] | null = null;
  if (codigos && codigos.length > 0) {
    const { data: empresas } = await supabase.from('empresas').select('id, codigo').in('codigo', codigos);
    idsEmpresa = ((empresas ?? []) as { id: string }[]).map((e) => e.id);
    if (idsEmpresa.length === 0) return { pendiente: CERO, aceptada: CERO, servida: CERO, rechazada: CERO, anulada: CERO };
  }

  const filas = await todasLasFilas<{ estado: string | null; situacion: string | null; total: number | null }>((desde) => {
    let q = supabase
      .from('ofertas')
      .select('estado, situacion, total')
      .gte('fecha', `${anio}-01-01`)
      .lte('fecha', `${anio}-12-31`);
    if (idsEmpresa) q = q.in('empresa_id', idsEmpresa);
    if (comercialId) q = q.eq('comercial_id', comercialId);
    return q.range(desde, desde + 999);
  });

  const salida: OfertasResumen = { pendiente: { ...CERO }, aceptada: { ...CERO }, servida: { ...CERO }, rechazada: { ...CERO }, anulada: { ...CERO } };
  for (const f of filas) {
    const e = estadoOferta(f);
    const grupo =
      e.texto.startsWith('Rechazada') ? 'rechazada'
      : e.texto === 'Anulada' ? 'anulada'
      : e.texto.startsWith('Servida') ? 'servida'
      : e.texto.startsWith('Aceptada') ? 'aceptada'
      : 'pendiente';
    salida[grupo].n += 1;
    salida[grupo].importe += f.total ?? 0;
  }
  return salida;
}
