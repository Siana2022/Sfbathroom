import { createClient } from '@/lib/supabase/server';
import { getEmpresaPorCodigo } from '@/lib/datos/facturacion';
import type { Filtros } from '@/lib/datos/filtros';
import { netaDeDocumento } from '@/lib/datos/neta';
import { getUsuario } from '@/lib/datos/role';
import { todasLasFilas, TAMANO_PAGINA } from '@/lib/datos/query';

export type AgingBucket = { label: string; min: number; max: number | null; importe: number };

export type ClienteCredito = {
  id: string;
  nombre: string;
  saldo: number;
  vencido: number;
  limite: number | null;
  riesgoVivo: number;
  consumoLimitePct: number | null;
  dso: number | null;
  dsoDelta: number | null;
};

export type CobrosData = {
  empresa: { id: string; codigo: string; nombre: string };
  saldoTotal: number;
  vencido: number;
  vencido90: number;
  enCarteraFuturo: number;
  dso: number | null;
  dsoDesvioDias: number;
  dsoDesvioEuros: number;
  riesgoVivoTotal: number;
  buckets: AgingBucket[];
  fuenteCartera: boolean;
  porCliente: ClienteCredito[];
};

type FilaAging = { cliente_id: string | null; pendiente: number; dias_mora: number };
type FilaFactura = { id: string; cliente_id: string | null; total: number; tipo_documento: string; fecha: string };
type FilaCobro = { cliente_id: string | null; importe: number; impagado: boolean; fecha: string };
type FilaPedido = { cliente_id: string | null; importe: number | null };

const TIPOS_SALDO = new Set(['factura', 'nota_cargo', 'abono']);
const DIAS_PACTADOS = 30;
const DIAS_REPASO = 30;

const DIA_MS = 86400000;

/** Roles que llevan cobros. Los comerciales no. */
const ROLES_COBROS = new Set(['admin', 'direccion', 'financiero', 'lectura', 'administracion']);

export async function getCobros(codigoEmpresa: string, anio: number, filtros?: Filtros): Promise<CobrosData> {
  const supabase = createClient();
  const empresa = await getEmpresaPorCodigo(codigoEmpresa);

  // Defensa en profundidad: aunque la ruta esté bloqueada para comerciales, esta
  // función no debe devolver deuda a quien no lleva cobros.
  const usuario = await getUsuario();
  if (!usuario || !ROLES_COBROS.has(usuario.rol ?? '')) {
    return {
      empresa,
      saldoTotal: 0,
      vencido: 0,
      vencido90: 0,
      enCarteraFuturo: 0,
      dso: null,
      dsoDesvioDias: 0,
      dsoDesvioEuros: 0,
      riesgoVivoTotal: 0,
      buckets: [],
      fuenteCartera: false,
      porCliente: [],
    };
  }

  const clienteId = filtros?.cliente;

  // Fuente preferente: vencimientos reales de A3ERP (cobros_cartera).
  let carteraQuery = supabase
    .from('cobros_cartera')
    .select('cliente_id, pendiente, fecha_vencimiento')
    .eq('empresa_id', empresa.id);
  if (clienteId) carteraQuery = carteraQuery.eq('cliente_id', clienteId);
  const { data: cartera, error: carteraError } = await carteraQuery;

  let saldoTotal = 0;
  let vencidoTotal = 0;
  let vencido90 = 0;
  let enCarteraFuturo = 0;
  const vencidoPorCliente = new Map<string, number>();
  const saldoPorCliente = new Map<string, number>();
  const buckets: AgingBucket[] = [
    { label: 'Al corriente', min: -Infinity, max: -0.000001, importe: 0 },
    { label: 'Mora 1-30', min: 0, max: 30, importe: 0 },
    { label: 'Mora 31-60', min: 31, max: 60, importe: 0 },
    { label: 'Mora 61-90', min: 61, max: 90, importe: 0 },
    { label: 'Mora +90', min: 91, max: null, importe: 0 },
  ];

  // DSO: saldo abierto actual ÷ ventas de los últimos 365 días (neta12m)
  let neta12m = 0;
  {
    const hoy = Math.floor(Date.now() / DIA_MS);
    const hace12m = new Date((hoy - 365) * DIA_MS).toISOString().slice(0, 10);
    let q = supabase
      .from('facturas')
      .select('total, tipo_documento, fecha')
      .eq('empresa_id', empresa.id)
      .gte('fecha', hace12m);
    if (clienteId) q = q.eq('cliente_id', clienteId);
    const data = await todasLasFilas<FilaFactura>((desde) => q.range(desde, desde + TAMANO_PAGINA - 1));
    for (const row of data) {
      neta12m += netaDeDocumento(row.tipo_documento, row.total);
    }
  }

  // Fuente preferente: resumen agregado en SQL de los vencimientos reales.
  const { data: resumenRaw, error: resumenError } = await supabase.rpc('cobros_resumen', {
    p_codigo_empresa: codigoEmpresa,
    p_cliente: clienteId ?? null,
  });
  const resumen = !resumenError && resumenRaw
    ? (resumenRaw as {
        saldo: number;
        vencido: number;
        vencido90: number;
        futuro: number;
        buckets: { corriente: number; d1_30: number; d31_60: number; d61_90: number; d90: number };
        por_cliente: { cliente_id: string; saldo: number; vencido: number }[];
      })
    : null;
  const fuenteCartera = Boolean(resumen);

  if (resumen) {
    saldoTotal = Number(resumen.saldo ?? 0);
    vencidoTotal = Number(resumen.vencido ?? 0);
    vencido90 = Number(resumen.vencido90 ?? 0);
    enCarteraFuturo = Number(resumen.futuro ?? 0);
    buckets[0].importe = Number(resumen.buckets?.corriente ?? 0);
    buckets[1].importe = Number(resumen.buckets?.d1_30 ?? 0);
    buckets[2].importe = Number(resumen.buckets?.d31_60 ?? 0);
    buckets[3].importe = Number(resumen.buckets?.d61_90 ?? 0);
    buckets[4].importe = Number(resumen.buckets?.d90 ?? 0);
    for (const c of resumen.por_cliente ?? []) {
      saldoPorCliente.set(c.cliente_id, Number(c.saldo ?? 0));
      vencidoPorCliente.set(c.cliente_id, Number(c.vencido ?? 0));
    }
  } else {
    let agingQuery = supabase
      .from('v_aging')
      .select('cliente_id, pendiente, dias_mora')
      .eq('empresa_id', empresa.id);
    if (clienteId) agingQuery = agingQuery.eq('cliente_id', clienteId);
    const filas = await todasLasFilas<FilaAging>((desde) =>
      agingQuery.range(desde, desde + TAMANO_PAGINA - 1),
    );
    for (const f of filas) {
      const pend = Number(f.pendiente ?? 0);
      saldoTotal += pend;
      if (f.cliente_id) saldoPorCliente.set(f.cliente_id, (saldoPorCliente.get(f.cliente_id) ?? 0) + pend);
      if (pend <= 0) continue;
      const dias = Number(f.dias_mora ?? 0);
      if (dias >= 0) vencidoTotal += pend;
      if (dias > 90) vencido90 += pend;
      for (const b of buckets) {
        const enRango = dias >= b.min && (b.max === null || dias <= b.max);
        if (enRango) b.importe += pend;
      }
      if (f.cliente_id && dias >= 0) {
        vencidoPorCliente.set(f.cliente_id, (vencidoPorCliente.get(f.cliente_id) ?? 0) + pend);
      }
    }
    enCarteraFuturo = saldoTotal - vencidoTotal;
  }

  const dso = neta12m > 0 ? saldoTotal / (neta12m / 365) : null;
  const dsoDesvioDias = dso !== null ? Math.max(0, dso - DIAS_PACTADOS) : 0;
  // Desvío en euros: días de exceso × venta diaria (neta12m/365), no × saldo.
  const dsoDesvioEuros = dsoDesvioDias > 0 ? (neta12m / 365) * dsoDesvioDias : 0;

  const hoy = Math.floor(Date.now() / DIA_MS);
  const hoyMenosRepaso = hoy - DIAS_REPASO;

  let facturasQuery = supabase
    .from('facturas')
    .select('id, cliente_id, total, tipo_documento, fecha')
    .eq('empresa_id', empresa.id)
    .in('tipo_documento', ['factura', 'nota_cargo', 'abono'])
    .gte('fecha', new Date((hoy - 400) * DIA_MS).toISOString().slice(0, 10));
  if (clienteId) facturasQuery = facturasQuery.eq('cliente_id', clienteId);
  const facturas = await todasLasFilas<FilaFactura>((desde) => facturasQuery.range(desde, desde + TAMANO_PAGINA - 1));

  let cobrosQuery = supabase
    .from('cobros')
    .select('cliente_id, importe, impagado, fecha')
    .eq('empresa_id', empresa.id);
  if (clienteId) cobrosQuery = cobrosQuery.eq('cliente_id', clienteId);
  // Sin paginar, PostgREST corta en 1.000: se perdían pagos y el saldo por cliente
  // salía inflado.
  const cobrosRaw = await todasLasFilas<FilaCobro>((desde) =>
    cobrosQuery.range(desde, desde + TAMANO_PAGINA - 1),
  );
  const cobros = cobrosRaw.filter((c) => !c.impagado);

  let pedidosQuery = supabase
    .from('pedidos')
    .select('cliente_id, importe')
    .eq('empresa_id', empresa.id)
    .eq('estado', 'pendiente');
  if (clienteId) pedidosQuery = pedidosQuery.eq('cliente_id', clienteId);
  const pedidos = await todasLasFilas<FilaPedido>((desde) => pedidosQuery.range(desde, desde + TAMANO_PAGINA - 1));

  let clisQuery = supabase.from('clientes').select('id, nombre, limite_credito').eq('empresa_id', empresa.id);
  if (clienteId) clisQuery = clisQuery.eq('id', clienteId);
  const clientes = await todasLasFilas<{ id: string; nombre: string; limite_credito: number | null }>((desde) =>
    clisQuery.range(desde, desde + TAMANO_PAGINA - 1),
  );

  const carteraPedido = new Map<string, number>();
  let riesgoVivoTotal = 0;
  for (const p of pedidos) {
    if (!p.cliente_id) continue;
    const im = Number(p.importe ?? 0);
    carteraPedido.set(p.cliente_id, (carteraPedido.get(p.cliente_id) ?? 0) + im);
    riesgoVivoTotal += im;
  }
  riesgoVivoTotal += saldoTotal;

  const neta12mCliente = new Map<string, number>();
  const saldoHoy = new Map<string, number>();
  const saldoRepaso = new Map<string, number>();
  const neta12mRepaso = new Map<string, number>();
  const sumaPorCliente = (m: Map<string, number>, cli: string, importe: number) =>
    m.set(cli, (m.get(cli) ?? 0) + importe);

  for (const f of facturas) {
    if (!f.cliente_id) continue;
    const dia = Math.floor(Date.parse(f.fecha) / DIA_MS);
    const total = netaDeDocumento(f.tipo_documento, f.total);
    if (TIPOS_SALDO.has(f.tipo_documento)) {
      if (dia <= hoy) sumaPorCliente(saldoHoy, f.cliente_id, total);
      if (dia <= hoyMenosRepaso) sumaPorCliente(saldoRepaso, f.cliente_id, total);
      if (dia > hoy - 365) sumaPorCliente(neta12mCliente, f.cliente_id, total);
      if (dia > hoyMenosRepaso - 365 && dia <= hoyMenosRepaso) sumaPorCliente(neta12mRepaso, f.cliente_id, total);
    }
  }
  for (const c of cobros) {
    if (!c.cliente_id) continue;
    const dia = Math.floor(Date.parse(c.fecha) / DIA_MS);
    const importe = Number(c.importe ?? 0);
    if (dia <= hoy) sumaPorCliente(saldoHoy, c.cliente_id, -importe);
    if (dia <= hoyMenosRepaso) sumaPorCliente(saldoRepaso, c.cliente_id, -importe);
  }

  const nombreCliente = new Map(clientes.map((c) => [c.id, c.nombre]));
  const limiteCliente = new Map(clientes.map((c) => [c.id, c.limite_credito]));
  // Los clientes del resumen también cuentan: antes se perdían los que solo tenían
  // deuda antigua.
  const claves = new Set([...saldoHoy.keys(), ...saldoPorCliente.keys(), ...carteraPedido.keys()]);

  const porCliente: ClienteCredito[] = [...claves]
    .map((id) => {
      // El saldo y el vencido tienen que salir del mismo sitio (el resumen del ERP).
      const saldo = saldoPorCliente.get(id) ?? saldoHoy.get(id) ?? 0;
      const netaClient = neta12mCliente.get(id) ?? 0;
      const dsoCliente = netaClient > 0 ? saldo / (netaClient / 365) : null;
      const saldoRep = saldoRepaso.get(id) ?? 0;
      const netaClientRep = neta12mRepaso.get(id) ?? 0;
      const dsoRep = netaClientRep > 0 ? saldoRep / (netaClientRep / 365) : null;
      const limite = limiteCliente.get(id) ?? null;
      const riesgo = saldo + (carteraPedido.get(id) ?? 0);
      return {
        id,
        nombre: nombreCliente.get(id) ?? '—',
        saldo,
        vencido: vencidoPorCliente.get(id) ?? 0,
        limite,
        riesgoVivo: riesgo,
        consumoLimitePct: limite && limite > 0 ? (riesgo / limite) * 100 : null,
        dso: dsoCliente,
        dsoDelta: dsoRep !== null && dsoCliente !== null ? dsoCliente - dsoRep : null,
      };
    })
    .sort((a, b) => b.saldo - a.saldo);

  return {
    empresa,
    saldoTotal,
    vencido: vencidoTotal,
    vencido90,
    enCarteraFuturo,
    dso,
    dsoDesvioDias,
    dsoDesvioEuros,
    riesgoVivoTotal,
    buckets,
    fuenteCartera,
    porCliente,
  };
}
