import { createClient } from '@/lib/supabase/server';
import { getPresupuesto } from '@/lib/datos/presupuesto';
import { getEmpresaPorCodigo } from '@/lib/datos/facturacion';
import { getConfiguracionUmbrales } from '@/lib/datos/configuracion';
import { getRol, puedeVerMargenes } from '@/lib/datos/role';
import { esComercialValido } from '@/lib/datos/filtros';
import { contarSufijos, grupoComercial } from '@/lib/agrupacionComercial';
import { filtrarPorIds, getFacturaIdsFiltradas, hayFiltros, type Filtros } from '@/lib/datos/filtros';
import { netaDeDocumento } from '@/lib/datos/neta';
import { lineasPorFacturas } from '@/lib/datos/lineas';
import { todasLasFilas, TAMANO_PAGINA } from '@/lib/datos/query';
import { ventasAnioRpc } from '@/lib/datos/ventas';

export type ComercialRow = {
  id: string;
  nombre: string;
  neta: number;
  /** Neta del mismo periodo del año anterior (para la variación del ranking). */
  netaPrev: number;
  /** Unidades facturadas (con signo de abono). */
  unidades: number;
  facturas: number;
  clientes: number;
  descuentoMedio: number;
  pedidos: number;
  margenPct: number | null;
  margenAbs: number | null;
  presupuesto: number;
  cumplimientoPct: number | null;
  nuevos: number;
  perdidos: number;
  trimNeta: number;
  saturacionImporte: boolean;
  saturacionClientes: boolean;
  secciones: ComercialRow[];
};

export type ActividadData = {
  empresa: { id: string; codigo: string; nombre: string };
  anio: number;
  sinAccesoMargen: boolean;
  comerciales: ComercialRow[];
  listas: {
    nuevos: { cliente: string; comercial: string }[];
    perdidos: { cliente: string; comercial: string }[];
  };
  agenda: {
    reuniones: number;
    ganadas: number;
    perdidas: number;
    tasaCierre: number | null;
    importe: number;
  };
};

type Fila = { id: string; comercial_id: string | null; cliente_id: string | null; base_imponible: number; tipo_documento: string; descuento_pie: number; fecha: string };
type FilaComercial = { id: string; nombre: string };
type FilaPedido = { comercial_id: string | null };
type FilaPrevia = {
  id: string;
  comercial_id: string | null;
  cliente_id: string | null;
  base_imponible: number;
  tipo_documento: string;
};
type FilaLinea = { factura_id: string; articulo_id: string | null; cantidad: number; importe: number; coste_unitario: number | null };
type FilaArticulo = { id: string; coste_unitario: number | null };
type FilaPresupuesto = { comercial_id: string | null; importe: number };

const UMBRALES_DEFECTO: Record<string, number> = {
  'comerciales.saturacion_importe': 1500000,
  'comerciales.saturacion_clientes': 60,
};

export async function getActividad(codigoEmpresa: string, anio: number, filtros?: Filtros): Promise<ActividadData> {
  const supabase = createClient();
  const empresa = await getEmpresaPorCodigo(codigoEmpresa);
  const anioPrevio = anio - 1;

  const idsComunes = await getFacturaIdsFiltradas(supabase, empresa.id, filtros ?? {}, `${anioPrevio}-01-01`, `${anio}-12-31`);
  // Camino rápido sin filtros: líneas del año en una sola llamada (RPC ventas_anio) y coste de
  // artículos en una sola consulta de catálogo, en paralelo con el resto.
  const sinFiltros = !filtros || !hayFiltros(filtros);

  const [ventasAnio, filasRes, filasPreviasRes, pedidosRes, presupuestoRes, config, articulosCosteRaw] = await Promise.all([
    sinFiltros ? ventasAnioRpc(supabase, codigoEmpresa, anio) : Promise.resolve(null),
    todasLasFilas<Fila>((desde) =>
      supabase
        .from('facturas')
        .select('id, comercial_id, cliente_id, base_imponible, tipo_documento, descuento_pie, fecha')
        .eq('empresa_id', empresa.id)
        .in('tipo_documento', ['factura', 'abono', 'nota_cargo'])
        .gte('fecha', `${anio}-01-01`)
        .lte('fecha', `${anio}-12-31`)
        .range(desde, desde + TAMANO_PAGINA - 1)
    ),
    // Año anterior: además de para clientes nuevos/perdidos, ahora da la neta previa
    // (misma semántica que el año en curso: factura, abono y nota_cargo).
    todasLasFilas<FilaPrevia>((desde) =>
      supabase
        .from('facturas')
        .select('id, comercial_id, cliente_id, base_imponible, tipo_documento')
        .eq('empresa_id', empresa.id)
        .in('tipo_documento', ['factura', 'abono', 'nota_cargo'])
        .gte('fecha', `${anioPrevio}-01-01`)
        .lte('fecha', `${anioPrevio}-12-31`)
        .range(desde, desde + TAMANO_PAGINA - 1)
    ),
    todasLasFilas<FilaPedido>((desde) =>
      supabase
        .from('pedidos')
        .select('comercial_id')
        .eq('empresa_id', empresa.id)
        .gte('fecha_entrada', `${anio}-01-01`)
        .lte('fecha_entrada', `${anio}-12-31`)
        .range(desde, desde + TAMANO_PAGINA - 1)
    ),
    getPresupuesto(supabase, empresa.id, anio).then((data) => ({ data })),
    getConfiguracionUmbrales(),
    todasLasFilas<FilaArticulo>((desde) =>
      supabase
        .from('articulos')
        .select('id, coste_unitario')
        .eq('empresa_id', empresa.id)
        .range(desde, desde + TAMANO_PAGINA - 1)
    ),
  ]);

  const filas = filtrarPorIds(filasRes, idsComunes);
  const filasPrevias = filtrarPorIds(filasPreviasRes, idsComunes);
  const pedidosPorComercial = new Map<string, number>();
  for (const p of pedidosRes) {
    if (p.comercial_id) pedidosPorComercial.set(p.comercial_id, (pedidosPorComercial.get(p.comercial_id) ?? 0) + 1);
  }

  const umbralMap = new Map<string, number>();
  for (const u of config) umbralMap.set(`${u.modulo}.${u.nombre}`, u.umbral ?? UMBRALES_DEFECTO[`${u.modulo}.${u.nombre}`] ?? 0);
  const satImporte = umbralMap.get('comerciales.saturacion_importe') ?? UMBRALES_DEFECTO['comerciales.saturacion_importe'];
  const satClientes = umbralMap.get('comerciales.saturacion_clientes') ?? UMBRALES_DEFECTO['comerciales.saturacion_clientes'];

  // margen por comercial: factura -> línea -> articulo
  const ids = filas.map((f) => f.id);
  const comercialDeFactura = new Map<string, string | null>();
  for (const f of filas) {
    comercialDeFactura.set(f.id, f.comercial_id);
  }

  // Líneas del año: del RPC ventas_anio si está disponible; si no, camino antiguo.
  let lineas: FilaLinea[] = [];
  if (ventasAnio) {
    lineas = ventasAnio.lineas as unknown as FilaLinea[];
  } else if (ids.length) {
    lineas = await lineasPorFacturas<FilaLinea>(supabase, 'factura_id, articulo_id, cantidad, importe, coste_unitario', ids);
  }
  // Coste por artículo (catálogo completo, traído en paralelo arriba).
  const articuloCoste = new Map<string, number | null>();
  for (const a of articulosCosteRaw) articuloCoste.set(a.id, a.coste_unitario);

  const porComercial = new Map<
    string,
    { neta: number; trimNeta: number; facturas: number; clientes: Set<string>; descuento: number; unidades: number; margenImporte: number; margenCoste: number }
  >();
  const clientesPrevio = new Map<string, Set<string>>();
  const netaPreviaPorComercial = new Map<string, number>();

  const mesActual = new Date().getMonth() + 1;
  const trimActual = Math.floor((mesActual - 1) / 3) + 1;

  const tipoPorFactura = new Map<string, string>();
  for (const f of filas) {
    tipoPorFactura.set(f.id, f.tipo_documento);
  }

  for (const f of filas) {
    const key = f.comercial_id ?? '';
    const c = porComercial.get(key) ?? { neta: 0, trimNeta: 0, facturas: 0, clientes: new Set<string>(), descuento: 0, unidades: 0, margenImporte: 0, margenCoste: 0 };
    c.neta += netaDeDocumento(f.tipo_documento, f.base_imponible);
    c.facturas += 1;
    if (f.cliente_id) c.clientes.add(f.cliente_id);
    c.descuento += Number(f.descuento_pie ?? 0);
    const trim = Math.floor((Number(f.fecha.slice(5, 7)) - 1) / 3) + 1;
    if (trim === trimActual) c.trimNeta += netaDeDocumento(f.tipo_documento, f.base_imponible);
    porComercial.set(key, c);
  }

  for (const l of lineas) {
    const comercialId = comercialDeFactura.get(l.factura_id);
    const key = comercialId ?? '';
    const c = porComercial.get(key);
    if (!c) continue;
    // Las líneas de abono ya vienen con cantidad e importe negativos: no se
    // vuelve a aplicar el signo (era una doble negación y los abonos sumaban).
    c.unidades += Number(l.cantidad ?? 0);
    c.margenImporte += Number(l.importe ?? 0);
    const coste = Number(l.coste_unitario ?? articuloCoste.get(l.articulo_id ?? '') ?? 0);
    c.margenCoste += Number(l.cantidad ?? 0) * coste;
  }

  for (const f of filasPrevias) {
    const key = f.comercial_id ?? '';
    // La lista de clientes del año anterior se mantiene sobre facturas (como antes);
    // la neta previa sí suma abonos y notas de cargo, igual que el año en curso.
    if (f.tipo_documento === 'factura') {
      const set = clientesPrevio.get(key) ?? new Set<string>();
      if (f.cliente_id) set.add(f.cliente_id);
      clientesPrevio.set(key, set);
    }
    netaPreviaPorComercial.set(
      key,
      (netaPreviaPorComercial.get(key) ?? 0) + netaDeDocumento(f.tipo_documento, f.base_imponible),
    );
  }

  const presupuestoPorComercial = new Map<string, number>();
  const { data: objetivos } = await supabase
    .from('objetivos_comercial')
    .select('comercial_id, importe')
    .eq('empresa_id', empresa.id)
    .eq('anio', anio);
  if (Array.isArray(objetivos) && objetivos.length > 0) {
    for (const o of objetivos as { comercial_id: string; importe: number }[]) {
      if (filtros?.comercial && o.comercial_id !== filtros.comercial) continue;
      presupuestoPorComercial.set(o.comercial_id, Number(o.importe ?? 0));
    }
  } else {
    for (const p of (presupuestoRes.data ?? []) as FilaPresupuesto[]) {
      if (filtros?.comercial && p.comercial_id !== filtros.comercial) continue;
      if (p.comercial_id) presupuestoPorComercial.set(p.comercial_id, (presupuestoPorComercial.get(p.comercial_id) ?? 0) + Number(p.importe ?? 0));
    }
  }

  const agendaQ = supabase
    .from('agenda')
    .select('estado, importe_estimado, comercial_id')
    .eq('empresa_id', empresa.id)
    .gte('fecha', `${anio}-01-01`)
    .lte('fecha', `${anio}-12-31`);
  const { data: agendaFilas } = await agendaQ;

  const { data: comerciales } = await supabase.from('comerciales').select('id, nombre').eq('activo', true);
  const filasComerciales = ((comerciales ?? []) as FilaComercial[]).filter(
    (c) => esComercialValido(c.nombre) && (!filtros?.comercial || c.id === filtros.comercial),
  );

  const rol = await getRol();
  const sinAccesoMargen = !puedeVerMargenes(rol);

  const clientesRes = await todasLasFilas<{ id: string; nombre: string }>((desde) =>
    supabase.from('clientes').select('id, nombre').eq('empresa_id', empresa.id).range(desde, desde + TAMANO_PAGINA - 1),
  );
  const nombreCliente = new Map(clientesRes.map((c) => [c.id, c.nombre]));

  // Nuevos y perdidos ÚNICOS por empresa (un cliente cuenta una vez).
  const nombreComercial = new Map(filasComerciales.map((c) => [c.id, c.nombre]));
  const activosGlobal = new Set<string>();
  const previoGlobal = new Set<string>();
  for (const c of filasComerciales) {
    for (const id of porComercial.get(c.id)?.clientes ?? []) activosGlobal.add(id);
    for (const id of clientesPrevio.get(c.id) ?? []) previoGlobal.add(id);
  }

  // Comercial con más facturación de cada cliente este año (para asignarlo en el listado).
  const netaPorCliente = new Map<string, Map<string, number>>();
  for (const f of filas) {
    if (!f.cliente_id || !f.comercial_id) continue;
    const m = netaPorCliente.get(f.cliente_id) ?? new Map<string, number>();
    m.set(f.comercial_id, (m.get(f.comercial_id) ?? 0) + netaDeDocumento(f.tipo_documento, f.base_imponible));
    netaPorCliente.set(f.cliente_id, m);
  }
  const comercialPrincipal = (clienteId: string): string => {
    const m = netaPorCliente.get(clienteId);
    if (!m || m.size === 0) return '—';
    const [id] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    return nombreComercial.get(id) ?? '—';
  };

  const listaNuevos: { cliente: string; comercial: string }[] = [...activosGlobal]
    .filter((id) => !previoGlobal.has(id))
    .map((id) => ({ cliente: nombreCliente.get(id) ?? '—', comercial: comercialPrincipal(id) }))
    .sort((a, b) => a.cliente.localeCompare(b.cliente, 'es'));

  const listaPerdidos: { cliente: string; comercial: string }[] = [...previoGlobal]
    .filter((id) => !activosGlobal.has(id))
    .map((id) => ({ cliente: nombreCliente.get(id) ?? '—', comercial: comercialPrincipal(id) }))
    .sort((a, b) => a.cliente.localeCompare(b.cliente, 'es'));

  let reuniones = 0;
  let ganadas = 0;
  let perdidas = 0;
  let importeAgenda = 0;
  for (const a of (agendaFilas ?? []) as { estado: string; importe_estimado: number | null; comercial_id: string | null }[]) {
    if (filtros?.comercial && a.comercial_id !== filtros.comercial) continue;
    reuniones += 1;
    if (a.estado === 'ganada') {
      ganadas += 1;
      importeAgenda += Number(a.importe_estimado ?? 0);
    } else if (a.estado === 'perdida') {
      perdidas += 1;
    }
  }

  const comercialesRes: ComercialRow[] = filasComerciales.map((c) => {
    const v = porComercial.get(c.id);
    const previo = clientesPrevio.get(c.id);
    const activosAnio = v?.clientes ?? new Set<string>();

    const margenImporte = v?.margenImporte ?? 0;
    const margeCoste = v?.margenCoste ?? 0;
    const presupuesto = presupuestoPorComercial.get(c.id) ?? 0;
    const nuevos = [...activosAnio].filter((x) => !previo?.has(x)).length;
    const perdidos = [...(previo ?? [])].filter((x) => !activosAnio.has(x)).length;

    return {
      id: c.id,
      nombre: c.nombre,
      neta: v?.neta ?? 0,
      netaPrev: netaPreviaPorComercial.get(c.id) ?? 0,
      unidades: v?.unidades ?? 0,
      facturas: v?.facturas ?? 0,
      clientes: activosAnio.size,
      descuentoMedio: v && v.facturas > 0 ? v.descuento / v.facturas : 0,
      pedidos: pedidosPorComercial.get(c.id) ?? 0,
      margenPct: sinAccesoMargen || margenImporte <= 0 ? null : ((margenImporte - margeCoste) / margenImporte) * 100,
      margenAbs: sinAccesoMargen ? null : margenImporte - margeCoste,
      presupuesto,
      cumplimientoPct: presupuesto > 0 ? ((v?.neta ?? 0) / presupuesto) * 100 : null,
      nuevos,
      perdidos,
      trimNeta: v?.trimNeta ?? 0,
      saturacionImporte: (v?.trimNeta ?? 0) > satImporte,
      saturacionClientes: activosAnio.size > satClientes,
      secciones: [],
    };
  }).sort((a, b) => b.neta - a.neta);

  return {
    empresa,
    anio,
    sinAccesoMargen,
    comerciales: agrupar(comercialesRes),
    listas: { nuevos: listaNuevos, perdidos: listaPerdidos },
    agenda: {
      reuniones,
      ganadas,
      perdidas,
      tasaCierre: ganadas + perdidas > 0 ? (ganadas / (ganadas + perdidas)) * 100 : null,
      importe: importeAgenda,
    },
  };
}

// ─── Agrupación por cabecera (STARBATH / BIGMAT o sufijo repetido) ───
function agrupar(filas: ComercialRow[]): ComercialRow[] {
  const sufijos = contarSufijos(filas.map((f) => f.nombre));
  const mapa = new Map<string, { base: ComercialRow; secciones: ComercialRow[]; descuentoPonderado: number }>();

  for (const f of filas) {
    const { base, seccion } = grupoComercial(f.nombre, sufijos);
    const g = mapa.get(base) ?? {
      // Los campos acumulativos arrancan a cero: si se copian de `f` y luego se
      // suman, el primer comercial de cada grupo cuenta dos veces.
      base: {
        ...f,
        nombre: base,
        secciones: [],
        neta: 0,
        netaPrev: 0,
        unidades: 0,
        facturas: 0,
        clientes: 0,
        pedidos: 0,
        presupuesto: 0,
        nuevos: 0,
        perdidos: 0,
        trimNeta: 0,
        margenAbs: 0,
        descuentoMedio: 0,
      },
      secciones: [],
      descuentoPonderado: 0,
    };

    g.base.neta += f.neta;
    g.base.netaPrev += f.netaPrev;
    g.base.unidades += f.unidades;
    g.base.facturas += f.facturas;
    g.base.clientes += f.clientes;
    g.base.pedidos += f.pedidos;
    g.base.presupuesto += f.presupuesto;
    g.base.nuevos += f.nuevos;
    g.base.perdidos += f.perdidos;
    g.base.trimNeta += f.trimNeta;
    g.base.margenAbs = (g.base.margenAbs ?? 0) + (f.margenAbs ?? 0);
    g.descuentoPonderado += f.descuentoMedio * f.facturas;
    if (seccion) g.secciones.push({ ...f, nombre: seccion, secciones: [] });

    mapa.set(base, g);
  }

  const salida: ComercialRow[] = [];
  for (const g of mapa.values()) {
    const b = g.base;
    b.descuentoMedio = b.facturas > 0 ? g.descuentoPonderado / b.facturas : 0;
    b.margenPct = b.margenAbs !== null && b.neta > 0 ? (b.margenAbs / b.neta) * 100 : null;
    b.cumplimientoPct = b.presupuesto > 0 ? (b.neta / b.presupuesto) * 100 : null;
    b.secciones = g.secciones.sort((a, b2) => b2.neta - a.neta);
    salida.push(b);
  }
  return salida.sort((a, b) => b.neta - a.neta);
}
