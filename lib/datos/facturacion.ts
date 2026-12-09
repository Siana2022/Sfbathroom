import { createClient } from '@/lib/supabase/server';
import { memo, memoDiario } from '@/lib/perf/memo';
import { getUsuario } from '@/lib/datos/role';
import { filtrarPorIds, getFacturaIdsFiltradas, hayFiltros, type Filtros } from '@/lib/datos/filtros';
import { lineasPorFacturas } from '@/lib/datos/lineas';
import { todasLasFilas, TAMANO_PAGINA } from '@/lib/datos/query';
import { getPresupuesto } from '@/lib/datos/presupuesto';
import { ventasFiltradoRpc } from '@/lib/datos/ventas';
import { contarSufijos, grupoComercial } from '@/lib/agrupacionComercial';

export type EmpresaSel = { id: string; codigo: string; nombre: string };

export type SerieMes = {
  mes: number;
  neta: number;
  unidades: number;
  facturas: number;
  presupuesto: number | null;
  netaPrevio: number | null;
};

export type ClienteTop = { id: string; nombre: string; neta: number };

export type FacturacionData = {
  empresa: EmpresaSel;
  anio: number;
  anioPrevio: number;
  neta: number;
  netaPrevioTotal: number;
  unidades: number;
  abonosYNotas: number;
  nFacturas: number;
  ticketMedio: number;
  precioMedio: number;
  presupuesto: number;
  cumplimiento: number | null;
  series: SerieMes[];
  topClientes: ClienteTop[];
};

const MESES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const TIPOS_FACTURA = new Set(['factura']);
// Unidades NETAS (como el informe "Facturas de venta" de A3ERP): facturas + notas de cargo
// − abonos. Las líneas de abono ya vienen con cantidad negativa.
const TIPOS_UNIDADES = new Set(['factura', 'abono', 'nota_cargo']);

type FilaFactura = { id: string; cliente_id: string | null; fecha: string; tipo_documento: string; base_imponible: number };
type FilaLinea = { factura_id: string; cantidad: number };

export type Variacion = {
  delta: number;
  precio: number;
  volumen: number;
  mix: number;
  efectoClientes: { nuevos: number; perdidos: number; existentes: number };
};

type FilaFacturaVariacion = {
  id: string;
  cliente_id: string | null;
  fecha: string;
  tipo_documento: string;
};
type FilaLineaVariacion = { factura_id: string; articulo_id: string; cantidad: number; base_imponible: number | null };

// Camino rápido: la variación se calcula en Postgres (RPC perf_variacion), que respeta la
// cartera del rol. Devuelve null si la RPC no está desplegada aún o falla, para que el
// llamador caiga al cálculo en Node (compatibilidad con producción antes de aplicar 0039).
async function getVariacionRpc(
  supabase: ReturnType<typeof createClient>,
  codigoEmpresa: string,
  anio: number,
): Promise<Variacion | null> {
  const { data, error } = await supabase.rpc('perf_variacion', {
    p_codigo_empresa: codigoEmpresa,
    p_anio: anio,
  });
  if (error || !data) return null;
  const d = data as {
    delta: number;
    precio: number;
    volumen: number;
    mix: number;
    efecto_clientes: { nuevos: number; perdidos: number; existentes: number };
  };
  return {
    delta: Number(d.delta ?? 0),
    precio: Number(d.precio ?? 0),
    volumen: Number(d.volumen ?? 0),
    mix: Number(d.mix ?? 0),
    efectoClientes: {
      nuevos: Number(d.efecto_clientes?.nuevos ?? 0),
      perdidos: Number(d.efecto_clientes?.perdidos ?? 0),
      existentes: Number(d.efecto_clientes?.existentes ?? 0),
    },
  };
}

export async function getVariacion(codigoEmpresa: string, anio: number, filtros?: Filtros): Promise<Variacion> {
  const supabase = createClient();
  const empresa = await getEmpresaPorCodigo(codigoEmpresa);
  const anioPrevio = anio - 1;

  // Sin filtros (caso de portada/facturación por defecto): agrega en Postgres.
  if (!filtros || !hayFiltros(filtros)) {
    const rpc = await getVariacionRpc(supabase, codigoEmpresa, anio);
    if (rpc) return rpc;
  }

  // Con filtros: facturas+líneas ya filtradas en SQL (una llamada). Fallback al camino antiguo.
  const ventasFil = await ventasFiltradoRpc(supabase, codigoEmpresa, filtros ?? {}, `${anioPrevio}-01-01`, `${anio}-12-31`);
  let facturas: FilaFacturaVariacion[];
  if (ventasFil) {
    facturas = ventasFil.facturas as unknown as FilaFacturaVariacion[];
  } else {
    const [idsFiltrados, filasRes] = await Promise.all([
      getFacturaIdsFiltradas(supabase, empresa.id, filtros ?? {}, `${anioPrevio}-01-01`, `${anio}-12-31`),
      todasLasFilas<FilaFacturaVariacion>((desde) =>
        supabase
          .from('facturas')
          .select('id, cliente_id, fecha, tipo_documento')
          .eq('empresa_id', empresa.id)
          .gte('fecha', `${anioPrevio}-01-01`)
          .lte('fecha', `${anio}-12-31`)
          .range(desde, desde + TAMANO_PAGINA - 1)
      ),
    ]);
    facturas = filtrarPorIds(filasRes, idsFiltrados);
  }

  const infoPorId = new Map<string, { anio: number; tipo: string }>();
  const clientePorId = new Map<string, string | null>();
  for (const f of facturas) {
    infoPorId.set(f.id, { anio: Number(f.fecha.slice(0, 4)), tipo: f.tipo_documento });
    clientePorId.set(f.id, f.cliente_id);
  }

  const lineasArr = ventasFil
    ? (ventasFil.lineas as unknown as FilaLineaVariacion[])
    : await lineasPorFacturas<FilaLineaVariacion>(
        supabase,
        'factura_id, articulo_id, cantidad, base_imponible',
        [...infoPorId.keys()],
      );

  const unidades = new Map<string, number[]>(); // articulo -> [P0 unidades, P1 unidades]
  const valores = new Map<string, number[]>(); // articulo -> [P0 importe, P1 importe]
  const porCliente = new Map<string, [number, number]>(); // cliente -> [previo, actual]

  for (const l of lineasArr) {
    const info = infoPorId.get(l.factura_id);
    const cliente = clientePorId.get(l.factura_id);
    if (!info) continue;
    const idx = info.anio === anio ? 1 : 0;
    const importe = Number(l.base_imponible ?? 0);
    if (importe === 0) continue;

    if (l.articulo_id) {
      const u = (unidades.get(l.articulo_id) ?? [0, 0]) as [number, number];
      u[idx] += Number(l.cantidad ?? 0);
      unidades.set(l.articulo_id, u);
      const v = (valores.get(l.articulo_id) ?? [0, 0]) as [number, number];
      v[idx] += importe;
      valores.set(l.articulo_id, v);
    }
    if (cliente) {
      const c = porCliente.get(cliente) ?? [0, 0];
      c[idx] += importe;
      porCliente.set(cliente, c);
    }
  }

  let delta = 0;
  let efectoPrecio = 0;
  let restaVolumenMix = 0;
  let uPrev = 0;
  let uAct = 0;
  let vPrev = 0;
  for (const [articulo, vals] of valores) {
    const [v0, v1] = vals as [number, number];
    const [u0, u1] = (unidades.get(articulo) ?? [0, 0]) as [number, number];
    const p0 = u0 > 0 ? v0 / u0 : 0;
    const p1 = u1 > 0 ? v1 / u1 : 0;
    delta += v1 - v0;
    efectoPrecio += (p1 - p0) * u1;
    restaVolumenMix += (u1 - u0) * p0;
    uPrev += u0;
    uAct += u1;
    vPrev += v0;
  }
  const precioMedioPrev = uPrev > 0 ? vPrev / uPrev : 0;
  const efectoVolumen = (uAct - uPrev) * precioMedioPrev;
  const efectoMix = restaVolumenMix - efectoVolumen;

  const clientes = { nuevos: 0, perdidos: 0, existentes: 0 };
  for (const [previo, actual] of porCliente.values()) {
    if (previo === 0 && actual !== 0) clientes.nuevos += actual;
    else if (actual === 0 && previo !== 0) clientes.perdidos -= previo;
    else clientes.existentes += actual - previo;
  }

  return { delta, precio: efectoPrecio, volumen: efectoVolumen, mix: efectoMix, efectoClientes: clientes };
}

/** Caché diaria: las empresas cambian una vez al año, no en cada petición. */
export async function getEmpresaPorCodigo(codigo: string): Promise<EmpresaSel> {
  return memoDiario(`empresa:${codigo}`, () => leerEmpresa(codigo));
}

async function leerEmpresa(codigo: string): Promise<EmpresaSel> {
  const supabase = createClient();
  const { data } = await supabase
    .from('empresas')
    .select('id, codigo, nombre')
    .eq('codigo', codigo)
    .maybeSingle();
  if (data) return data as EmpresaSel;
  const { data: defecto } = await supabase
    .from('empresas')
    .select('id, codigo, nombre')
    .eq('codigo', 'SF')
    .maybeSingle();
  return (defecto as EmpresaSel) ?? { id: '', codigo: 'SF', nombre: 'SF Bathroom' };
}

// Camino rápido: los agregados de facturación se calculan en Postgres (RPC perf_facturacion),
// que respeta la cartera del rol. Solo cubre el caso SIN filtros (portada + facturación por
// defecto), que es la ruta caliente. El presupuesto se sigue leyendo aparte (tabla pequeña).
// Devuelve null si la RPC no está desplegada aún o falla → el llamador usa el camino en Node.
async function getFacturacionRpc(
  supabase: ReturnType<typeof createClient>,
  empresa: EmpresaSel,
  anio: number,
): Promise<FacturacionData | null> {
  const [rpcRes, presupuestoFilas] = await Promise.all([
    supabase.rpc('perf_facturacion', { p_codigo_empresa: empresa.codigo, p_anio: anio }),
    getPresupuesto(supabase, empresa.id, anio),
  ]);
  const presupuestoRes = { data: presupuestoFilas };
  if (rpcRes.error || !rpcRes.data) return null;

  const d = rpcRes.data as {
    neta: number;
    unidades: number;
    n_facturas: number;
    abonos_y_notas: number;
    neta_previo_total: number;
    series: { mes: number; neta: number; unidades: number; facturas: number; neta_previo: number | null }[];
    top_clientes: { id: string; nombre: string; neta: number }[];
  };

  const presupuestoMes = new Map<number, number>();
  let presupuesto = 0;
  for (const p of (presupuestoRes.data ?? []) as { mes: number; importe: number }[]) {
    const mes = Number(p.mes);
    const importe = Number(p.importe ?? 0);
    presupuestoMes.set(mes, (presupuestoMes.get(mes) ?? 0) + importe);
    presupuesto += importe;
  }

  const seriePorMes = new Map<number, { neta: number; unidades: number; facturas: number; neta_previo: number | null }>();
  for (const s of d.series ?? []) {
    seriePorMes.set(Number(s.mes), {
      neta: Number(s.neta ?? 0),
      unidades: Number(s.unidades ?? 0),
      facturas: Number(s.facturas ?? 0),
      neta_previo: s.neta_previo == null ? null : Number(s.neta_previo),
    });
  }

  const series: SerieMes[] = MESES.map((m) => {
    const s = seriePorMes.get(m);
    return {
      mes: m,
      neta: s?.neta ?? 0,
      unidades: s?.unidades ?? 0,
      facturas: s?.facturas ?? 0,
      presupuesto: presupuestoMes.get(m) ?? null,
      netaPrevio: s?.neta_previo ?? null,
    };
  });

  const neta = Number(d.neta ?? 0);
  const unidades = Number(d.unidades ?? 0);
  const nFacturas = Number(d.n_facturas ?? 0);
  const topClientes: ClienteTop[] = (d.top_clientes ?? []).map((c) => ({
    id: c.id,
    nombre: c.nombre ?? '—',
    neta: Number(c.neta ?? 0),
  }));

  return {
    empresa,
    anio,
    anioPrevio: anio - 1,
    neta,
    netaPrevioTotal: Number(d.neta_previo_total ?? 0),
    unidades,
    abonosYNotas: Number(d.abonos_y_notas ?? 0),
    nFacturas,
    ticketMedio: nFacturas > 0 ? neta / nFacturas : 0,
    precioMedio: unidades > 0 ? neta / unidades : 0,
    presupuesto,
    cumplimiento: presupuesto > 0 ? (neta / presupuesto) * 100 : null,
    series,
    topClientes,
  };
}

async function calcular_getFacturacion(codigoEmpresa: string, anio: number, filtros?: Filtros): Promise<FacturacionData> {
  const supabase = createClient();
  const empresa = await getEmpresaPorCodigo(codigoEmpresa);
  const anioPrevio = anio - 1;
  const at = String(anio);
  // Las fechas también son filtro: si no, se usaba la vista materializada del año
  // completo y el KPI ignoraba el rango elegido.
  const conFiltros = Boolean(
    filtros && (filtros.cliente || filtros.comercial || filtros.familia || filtros.marca || filtros.desde || filtros.hasta),
  );

  // Sin filtros: agrega en Postgres (RPC). Fallback al camino en Node si no está desplegada.
  if (!filtros || !hayFiltros(filtros)) {
    const rpc = await getFacturacionRpc(supabase, empresa, anio);
    if (rpc) return rpc;
  }

  const presupuestoP: Promise<{ data: unknown }> =
    filtros?.marca || filtros?.familia
      ? Promise.resolve({ data: [] as unknown[] })
      : getPresupuesto(supabase, empresa.id, anio).then((filas) => ({
          data: filas.filter(
            (f) =>
              (!filtros?.cliente || f.cliente_id === filtros.cliente) &&
              (!filtros?.comercial || f.comercial_id === filtros.comercial),
          ),
        }));

  // Con filtros: facturas+líneas ya filtradas en SQL (una llamada). Fallback al camino antiguo.
  const ventasFil = conFiltros
    ? await ventasFiltradoRpc(supabase, empresa.codigo, filtros ?? {}, `${anioPrevio}-01-01`, `${anio}-12-31`)
    : null;

  let facturas: FilaFactura[];
  let lineasPreCargadas: FilaLinea[] | null = null;
  let presupuestoRes: { data: unknown };
  let vistaRes: { data: unknown; error: unknown } = { data: null, error: null };

  if (ventasFil) {
    facturas = ventasFil.facturas as unknown as FilaFactura[];
    lineasPreCargadas = ventasFil.lineas as unknown as FilaLinea[];
    presupuestoRes = await presupuestoP;
  } else {
    const idsFiltrados = getFacturaIdsFiltradas(supabase, empresa.id, filtros ?? {}, `${anioPrevio}-01-01`, `${anio}-12-31`);
    const facturasP = todasLasFilas<FilaFactura>((desde) =>
      supabase
        .from('facturas')
        .select('id, cliente_id, fecha, tipo_documento, base_imponible')
        .eq('empresa_id', empresa.id)
        .gte('fecha', `${anioPrevio}-01-01`)
        .lte('fecha', `${anio}-12-31`)
        .range(desde, desde + TAMANO_PAGINA - 1)
    );
    const vistaP = conFiltros
      ? Promise.resolve({ data: null as unknown, error: null })
      : supabase
          .from('v_perf_facturacion_mensual')
          .select('mes, ejercicio, neta_total, n_facturas, unidades')
          .eq('empresa_id', empresa.id)
          .in('ejercicio', [anio, anioPrevio]);
    const [idsFiltradosRes, filasRes, pRes, vRes] = await Promise.all([idsFiltrados, facturasP, presupuestoP, vistaP]);
    facturas = filtrarPorIds(filasRes, idsFiltradosRes);
    presupuestoRes = pRes as { data: unknown };
    vistaRes = vRes as { data: unknown; error: unknown };
  }

  const curs = { neta: 0, unidades: 0, facturas: 0, abonosYNotas: 0 };
  const prev = { neta: 0, unidades: 0, facturas: 0 };

  const mesDeLaFactura = new Map<string, number>();
  const idsActivo: string[] = [];
  const idsPrevio: string[] = [];

  const netaMesCur = new Map<number, number>();
  const netaMesPrev = new Map<number, number>();
  const facturasMesCur = new Map<number, number>();
  const porCliente = new Map<string, number>();

  const vistaDisp = !conFiltros && !vistaRes.error && Array.isArray(vistaRes.data);

  if (vistaDisp) {
    for (const v of vistaRes.data as { mes: number; ejercicio: number; neta_total: number; n_facturas: number; unidades: number }[]) {
      const mes = Number(v.mes);
      if (Number(v.ejercicio) === anio) {
        curs.neta += Number(v.neta_total ?? 0);
        curs.unidades += Number(v.unidades ?? 0);
        curs.facturas += Number(v.n_facturas ?? 0);
        netaMesCur.set(mes, (netaMesCur.get(mes) ?? 0) + Number(v.neta_total ?? 0));
        facturasMesCur.set(mes, (facturasMesCur.get(mes) ?? 0) + Number(v.n_facturas ?? 0));
      } else {
        prev.neta += Number(v.neta_total ?? 0);
        prev.unidades += Number(v.unidades ?? 0);
        prev.facturas += Number(v.n_facturas ?? 0);
        netaMesPrev.set(mes, (netaMesPrev.get(mes) ?? 0) + Number(v.neta_total ?? 0));
      }
    }
  }

  for (const f of facturas) {
    const esActual = f.fecha.slice(0, 4) === at;
    const base = Number(f.base_imponible ?? 0);
    const esFactura = TIPOS_FACTURA.has(f.tipo_documento);
    const cuentaUnidades = TIPOS_UNIDADES.has(f.tipo_documento);
    if (esActual) {
      if (f.cliente_id) porCliente.set(f.cliente_id, (porCliente.get(f.cliente_id) ?? 0) + base);
      if (!esFactura) curs.abonosYNotas += 1;
    }
    if (vistaDisp) continue;
    const mes = Number(f.fecha.slice(5, 7));
    if (esActual) {
      curs.neta += base;
      netaMesCur.set(mes, (netaMesCur.get(mes) ?? 0) + base);
      if (esFactura) {
        curs.facturas += 1;
        facturasMesCur.set(mes, (facturasMesCur.get(mes) ?? 0) + 1);
      }
      if (cuentaUnidades) {
        idsActivo.push(f.id);
        mesDeLaFactura.set(f.id, mes);
      }
    } else {
      prev.neta += base;
      netaMesPrev.set(mes, (netaMesPrev.get(mes) ?? 0) + base);
      if (esFactura) prev.facturas += 1;
      if (cuentaUnidades) {
        idsPrevio.push(f.id);
        mesDeLaFactura.set(f.id, mes);
      }
    }
  }

  const unidadesMes = new Map<number, number>();
  const unidadesMesPrev = new Map<number, number>();
  if (!vistaDisp && (idsActivo.length || idsPrevio.length)) {
    const setIds = new Set([...idsActivo, ...idsPrevio]);
    const lineas = lineasPreCargadas
      ? lineasPreCargadas.filter((l) => setIds.has(l.factura_id))
      : await lineasPorFacturas<FilaLinea>(supabase, 'factura_id, cantidad', [...idsActivo, ...idsPrevio]);
    const setActivo = new Set(idsActivo);
    for (const l of lineas) {
      const cant = Number(l.cantidad ?? 0);
      const mes = mesDeLaFactura.get(l.factura_id);
      if (setActivo.has(l.factura_id)) {
        curs.unidades += cant;
        if (mes && mes <= 12) {
          unidadesMes.set(mes, (unidadesMes.get(mes) ?? 0) + cant);
        }
      } else if (mes && mes <= 12) {
        prev.unidades += cant;
        unidadesMesPrev.set(mes, (unidadesMesPrev.get(mes) ?? 0) + cant);
      }
    }
  } else if (vistaDisp) {
    for (const v of vistaRes.data as { mes: number; ejercicio: number; unidades: number }[]) {
      const mes = Number(v.mes);
      const u = Number(v.unidades ?? 0);
      if (Number(v.ejercicio) === anio) unidadesMes.set(mes, (unidadesMes.get(mes) ?? 0) + u);
      else unidadesMesPrev.set(mes, (unidadesMesPrev.get(mes) ?? 0) + u);
    }
  }

  const presupuestoFilas = (presupuestoRes.data ?? []) as { mes: number; importe: number }[];
  const presupuestoMes = new Map<number, number>();
  let presupuesto = 0;
  for (const p of presupuestoFilas) {
    const mes = Number(p.mes);
    const importe = Number(p.importe ?? 0);
    presupuestoMes.set(mes, (presupuestoMes.get(mes) ?? 0) + importe);
    presupuesto += importe;
  }

  const series: SerieMes[] = MESES.map((m) => ({
    mes: m,
    neta: netaMesCur.get(m) ?? 0,
    unidades: unidadesMes.get(m) ?? 0,
    facturas: facturasMesCur.get(m) ?? 0,
    presupuesto: presupuestoMes.get(m) ?? null,
    netaPrevio: netaMesPrev.get(m) ?? null,
  }));

  const topClientesRaw = [...porCliente.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  const topClientes: ClienteTop[] = [];
  if (topClientesRaw.length) {
    const { data: clis } = await supabase
      .from('clientes')
      .select('id, nombre')
      .in('id', topClientesRaw.map(([id]) => id));
    const nombrePorId = new Map((clis ?? []).map((c) => [c.id, (c as { nombre: string }).nombre]));
    for (const [id, neta] of topClientesRaw) {
      topClientes.push({ id, nombre: nombrePorId.get(id) ?? '—', neta });
    }
  }

  const neta = curs.neta;
  const unidades = curs.unidades;
  const ticketMedio = curs.facturas > 0 ? neta / curs.facturas : 0;
  const precioMedio = unidades > 0 ? neta / unidades : 0;
  const cumplimiento = presupuesto > 0 ? (neta / presupuesto) * 100 : null;

  return {
    empresa,
    anio,
    anioPrevio,
    neta,
    netaPrevioTotal: prev.neta,
    unidades,
    abonosYNotas: curs.abonosYNotas,
    nFacturas: curs.facturas,
    ticketMedio,
    precioMedio,
    presupuesto,
    cumplimiento,
    series,
    topClientes,
  };
}

// ─── Serie mensual de KPIs (año actual + previo) para el gráfico de evolución (RPC 0044) ───
export type SerieMensualKpi = {
  mes: number;
  netaCur: number;
  netaPrev: number | null;
  facturasCur: number;
  facturasPrev: number;
  unidadesCur: number;
  unidadesPrev: number;
  presupuesto: number;
};

export async function getSeriesKpisMensual(
  codigoEmpresa: string,
  anio: number,
  filtros?: Filtros,
): Promise<SerieMensualKpi[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc('perf_series_kpis_mensual', {
    p_codigo_empresa: codigoEmpresa,
    p_anio: anio,
    p_cliente: filtros?.cliente ?? null,
    p_comercial: filtros?.comercial ?? null,
    p_familia: filtros?.familia ?? null,
    p_marca: filtros?.marca ?? null,
  });
  if (error || !Array.isArray(data)) return [];
  return (data as {
    mes?: number;
    neta_cur?: number;
    neta_prev?: number | null;
    facturas_cur?: number;
    facturas_prev?: number;
    unidades_cur?: number;
    unidades_prev?: number;
    presupuesto_cur?: number;
  }[]).map((s) => ({
    mes: Number(s.mes ?? 0),
    netaCur: Number(s.neta_cur ?? 0),
    netaPrev: s.neta_prev == null ? null : Number(s.neta_prev),
    facturasCur: Number(s.facturas_cur ?? 0),
    facturasPrev: Number(s.facturas_prev ?? 0),
    unidadesCur: Number(s.unidades_cur ?? 0),
    unidadesPrev: Number(s.unidades_prev ?? 0),
    presupuesto: Number(s.presupuesto_cur ?? 0),
  }));
}

// ─── Rankings de la pestaña Facturación (RPC perf_rankings_facturacion, 0043) ───
export type RankingReferencia = { articulo: string; codigo: string | null; unidades: number; neta: number };
export type RankingCliente = { cliente: string; neta: number; unidades: number; comercial: string; netaPrev: number };
export type RankingComercialSeccion = { nombre: string; importe: number; unidades: number; importePrev: number };
export type RankingComercial = {
  comercial: string;
  anio: number;
  importe: number;
  unidades: number;
  importePrev: number;
  secciones: RankingComercialSeccion[];
};
export type RankingsFacturacion = {
  topReferencias: RankingReferencia[];
  topClientes: RankingCliente[];
  comerciales: RankingComercial[];
};

// TOP 10 referencias (respeta filtros), TOP 20 clientes y comerciales (global del año), con
// comparativa del año anterior. Todo calculado en SQL (una llamada). Devuelve listas vacías si el
// RPC no está desplegado o falla.
export async function getRankingsFacturacion(
  codigoEmpresa: string,
  anio: number,
  filtros?: Filtros,
): Promise<RankingsFacturacion> {
  const supabase = createClient();
  const vacio: RankingsFacturacion = { topReferencias: [], topClientes: [], comerciales: [] };
  const { data, error } = await supabase.rpc('perf_rankings_facturacion', {
    p_codigo_empresa: codigoEmpresa,
    p_anio: anio,
    p_cliente: filtros?.cliente ?? null,
    p_comercial: filtros?.comercial ?? null,
    p_familia: filtros?.familia ?? null,
    p_marca: filtros?.marca ?? null,
  });
  if (error || !data) return vacio;
  const d = data as {
    top_referencias?: { articulo?: string; codigo?: string | null; unidades?: number; neta?: number }[];
    top_clientes?: { cliente?: string; neta?: number; unidades?: number; comercial?: string; neta_prev?: number }[];
    comerciales?: { comercial?: string; anio?: number; importe?: number; unidades?: number; importe_prev?: number }[];
  };
  return {
    topReferencias: (d.top_referencias ?? []).map((r) => ({
      articulo: r.articulo ?? '—',
      codigo: r.codigo ?? null,
      unidades: Number(r.unidades ?? 0),
      neta: Number(r.neta ?? 0),
    })),
    topClientes: (d.top_clientes ?? []).map((c) => ({
      cliente: c.cliente ?? '—',
      neta: Number(c.neta ?? 0),
      unidades: Number(c.unidades ?? 0),
      comercial: c.comercial ?? '—',
      netaPrev: Number(c.neta_prev ?? 0),
    })),
    comerciales: agruparComerciales(
      (d.comerciales ?? []).map((c) => ({
        comercial: c.comercial ?? '—',
        anio: Number(c.anio ?? anio),
        importe: Number(c.importe ?? 0),
        unidades: Number(c.unidades ?? 0),
        importePrev: Number(c.importe_prev ?? 0),
      })),
    ),
  };
}

/** Agrupa los comerciales por cabecera (STARBATH/BIGMAT o sufijo repetido). */
function agruparComerciales(filas: Omit<RankingComercial, 'secciones'>[]): RankingComercial[] {
  const sufijos = contarSufijos(filas.map((f) => f.comercial));
  const mapa = new Map<string, RankingComercial>();
  for (const f of filas) {
    const { base, seccion } = grupoComercial(f.comercial, sufijos);
    const g = mapa.get(base) ?? { comercial: base, anio: f.anio, importe: 0, unidades: 0, importePrev: 0, secciones: [] };
    g.importe += f.importe;
    g.unidades += f.unidades;
    g.importePrev += f.importePrev;
    if (seccion) {
      g.secciones.push({ nombre: seccion, importe: f.importe, unidades: f.unidades, importePrev: f.importePrev });
    }
    mapa.set(base, g);
  }
  const salida = [...mapa.values()].sort((a, b) => b.importe - a.importe);
  for (const g of salida) g.secciones.sort((a, b) => b.importe - a.importe);
  return salida;
}

/** Caché de 5 minutos por usuario, empresa, año y filtros (la ingesta es diaria). */
export async function getFacturacion(codigoEmpresa: string, anio: number, filtros?: Filtros): Promise<FacturacionData> {
  const usuario = await getUsuario();
  const clave = `getFacturacion:${usuario?.id ?? 'anon'}:${codigoEmpresa}:${anio}:${JSON.stringify(filtros ?? {})}`;
  return memo(clave, () => calcular_getFacturacion(codigoEmpresa, anio, filtros), 30 * 60 * 1000);
}
