import { createClient } from '@/lib/supabase/server';
import { getEmpresaPorCodigo } from '@/lib/datos/facturacion';
import { netaDeDocumento } from '@/lib/datos/neta';
import { enLotes, todasLasFilas, TAMANO_PAGINA } from '@/lib/datos/query';

// Unidades NETAS (facturas + notas de cargo − abonos). Las líneas de abono ya llevan cantidad negativa.
const TIPOS_UNIDADES = new Set(['factura', 'abono', 'nota_cargo']);

export type FichaCliente = {
  cliente: {
    id: string;
    nombre: string;
    codigoErp: string | null;
    cif: string | null;
    nombreFiscal: string | null;
    direccion: string | null;
    poblacion: string | null;
    provincia: string | null;
    pais: string | null;
    telefono: string | null;
    email: string | null;
    personaContacto: string | null;
    formaPago: string | null;
    tarifaCodigo: string | null;
    diasPago: number | null;
    riesgoConcedido: number | null;
    riesgoActual: number | null;
    observaciones: string | null;
    descuento1: number | null;
    descuento2: number | null;
    descuento3: number | null;
    descuento4: number | null;
    estado: string;
    fechaPrimerPedido: string | null;
    comercial: string | null;
    grupo: string | null;
  };
  anio: number;
  neta: number;
  netaPrevio: number;
  deltaPct: number | null;
  facturas: number;
  ticketMedio: number;
  unidades: number;
  saldo: number;
  vencido: number;
  dsoDias: number | null;
  historico: { mes: string; neta: number }[];
  /** Últimos 12 meses frente a los mismos meses del año anterior. */
  comparativa: { etiqueta: string; actual: number; previo: number; titulo: string }[];
  ultimasFacturas: { id: string; fecha: string; numero: string | null; importe: number; tipo: string }[];
  topArticulos: { nombre: string; unidades: number; importe: number }[];
};

const MESES: Record<string, string> = {
  '01': 'Ene', '02': 'Feb', '03': 'Mar', '04': 'Abr', '05': 'May', '06': 'Jun',
  '07': 'Jul', '08': 'Ago', '09': 'Sep', '10': 'Oct', '11': 'Nov', '12': 'Dic',
};

/**
 * Código de empresa del cliente. La ficha no puede depender del selector de empresa:
 * desde el buscador global o desde un pedido se abre cualquier cliente, y con la
 * cookie puesta en otra sociedad `getFichaCliente` devolvía 404.
 */
export async function getCodigoEmpresaDeCliente(clienteId: string): Promise<string | null> {
  const supabase = createClient();
  const { data } = await supabase
    .from('clientes')
    .select('empresa_id, empresas(codigo)')
    .eq('id', clienteId)
    .maybeSingle();
  const fila = data as { empresa_id: string; empresas: { codigo: string } | null } | null;
  return fila?.empresas?.codigo ?? null;
}

export async function getFichaCliente(codigoEmpresa: string, clienteId: string, anio: number): Promise<FichaCliente | null> {
  const supabase = createClient();
  const empresa = await getEmpresaPorCodigo(codigoEmpresa);

  const { data: clienteRaw } = await supabase
    .from('clientes')
    .select('id, nombre, codigo_erp, cif, nombre_fiscal, direccion, poblacion, provincia, pais_facturacion, telefono, email, persona_contacto, forma_pago, tarifa_codigo, dias_pago, riesgo_concedido, riesgo_actual, estado, fecha_primer_pedido, comercial_id, grupo_id, observaciones, descuento_1, descuento_2, descuento_3, descuento_4')
    .eq('id', clienteId)
    .eq('empresa_id', empresa.id)
    .maybeSingle();
  if (!clienteRaw) return null;
  const c = clienteRaw as {
    id: string; nombre: string; codigo_erp: string | null; cif: string | null;
    nombre_fiscal: string | null; direccion: string | null; poblacion: string | null;
    provincia: string | null; pais_facturacion: string | null;
    telefono: string | null; email: string | null; persona_contacto: string | null;
    forma_pago: string | null; tarifa_codigo: string | null; dias_pago: number | null;
    riesgo_concedido: number | null; riesgo_actual: number | null; observaciones: string | null;
    descuento_1: number | null; descuento_2: number | null; descuento_3: number | null; descuento_4: number | null;
    estado: string;
    fecha_primer_pedido: string | null; comercial_id: string | null; grupo_id: string | null;
  };

  const [comercialRes, grupoRes] = await Promise.all([
    c.comercial_id
      ? supabase.from('comerciales').select('nombre').eq('id', c.comercial_id).maybeSingle()
      : Promise.resolve({ data: null }),
    c.grupo_id
      ? supabase.from('grupos_empresariales').select('nombre').eq('id', c.grupo_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const facturas = await todasLasFilas<{
    id: string;
    numero_erp: string | null;
    fecha: string;
    tipo_documento: string;
    total: number;
    base_imponible: number;
  }>((desde) =>
    supabase
      .from('facturas')
      .select('id, numero_erp, fecha, tipo_documento, total, base_imponible')
      .eq('empresa_id', empresa.id)
      .eq('cliente_id', clienteId)
      .gte('fecha', `${anio - 2}-01-01`)
      .range(desde, desde + TAMANO_PAGINA - 1),
  );
  const filas = facturas as unknown as { id: string; numero_erp: string | null; fecha: string; tipo_documento: string; total: number; base_imponible: number }[];

  const delAnio = filas.filter((f) => f.fecha.slice(0, 4) === String(anio));
  const delPrevio = filas.filter((f) => f.fecha.slice(0, 4) === String(anio - 1));
  const neta = delAnio.reduce((s, f) => s + netaDeDocumento(f.tipo_documento, f.base_imponible), 0);
  const netaPrevio = delPrevio.reduce((s, f) => s + netaDeDocumento(f.tipo_documento, f.base_imponible), 0);
  const facturasN = delAnio.filter((f) => f.tipo_documento !== 'abono').length;

  // histórico neto mensual (15 meses)
  const historico: FichaCliente['historico'] = [];
  const porMes = new Map<string, number>();
  const hace15 = new Date();
  hace15.setMonth(hace15.getMonth() - 14);
  hace15.setDate(1);
  for (const f of filas) {
    if (!f.fecha || f.fecha < hace15.toISOString().slice(0, 10)) continue;
    const clave = f.fecha.slice(0, 7);
    porMes.set(clave, (porMes.get(clave) ?? 0) + netaDeDocumento(f.tipo_documento, f.base_imponible));
  }
  const claves = [...porMes.keys()].sort();
  for (const clave of claves) {
    const [y, m] = clave.split('-');
    historico.push({ mes: `${MESES[m] ?? m} ${y.slice(2)}`, neta: porMes.get(clave) ?? 0 });
  }

  // unidades del año
  const facturasAnioIds = delAnio.filter((f) => TIPOS_UNIDADES.has(f.tipo_documento)).map((f) => f.id);
  let unidades = 0;
  let topMap = new Map<string, { nombre: string; unidades: number; importe: number }>();
  for (let i = 0; i < facturasAnioIds.length; i += 150) {
    const lote = facturasAnioIds.slice(i, i + 150);
    // Un lote de 150 facturas puede pasar de 1.000 líneas: hay que paginar.
    const lineas = await todasLasFilas<{ cantidad: number; importe: number; articulo_id: string | null }>((desde) =>
      supabase
        .from('factura_lineas')
        .select('cantidad, importe, articulo_id')
        .in('factura_id', lote)
        .range(desde, desde + TAMANO_PAGINA - 1),
    );
    for (const l of lineas) {
      unidades += Number(l.cantidad ?? 0);
      if (l.articulo_id) {
        const a = topMap.get(l.articulo_id) ?? { nombre: '', unidades: 0, importe: 0 };
        a.unidades += Number(l.cantidad ?? 0);
        a.importe += Number(l.importe ?? 0);
        topMap.set(l.articulo_id, a);
      }
    }
  }
  // Troceado: con muchas referencias la URL de `.in` supera el límite del gateway.
  const nombresArt = await enLotes<{ id: string; nombre: string }>(
    (lote, desde) =>
      supabase.from('articulos').select('id, nombre').in('id', lote).range(desde, desde + TAMANO_PAGINA - 1),
    [...topMap.keys()],
  );
  for (const a of nombresArt) {
    const t = topMap.get(a.id);
    if (t) t.nombre = a.nombre;
  }
  const topArticulos = [...topMap.values()]
    .filter((a) => a.nombre)
    .sort((a, b) => b.importe - a.importe)
    .slice(0, 10);

  // cartera: saldo + vencido + DSO client
  const { data: saldoRaw } = await supabase
    .from('v_saldo_clientes')
    .select('saldo_total, vencido')
    .eq('empresa_id', empresa.id)
    .eq('cliente_id', clienteId)
    .maybeSingle();
  const saldo = Number(saldoRaw?.saldo_total ?? 0);
  const vencido = Number(saldoRaw?.vencido ?? 0);

  const haceAnio = new Date();
  haceAnio.setFullYear(haceAnio.getFullYear() - 1);
  const neta12m = filas
    .filter((f) => f.fecha >= haceAnio.toISOString().slice(0, 10))
    .reduce((s, f) => s + netaDeDocumento(f.tipo_documento, f.total), 0);
  const dsoDias = neta12m > 0 ? saldo / (neta12m / 365) : null;

  const ultimas = [...filas]
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0))
    .slice(0, 8)
    .map((f) => ({ id: f.id, fecha: f.fecha, numero: f.numero_erp, importe: Number(f.total ?? 0), tipo: f.tipo_documento }));

  // Ventana móvil: los 12 meses cerrados hasta este mes, y los mismos del año anterior.
  const porMesTotal = new Map<string, number>();
  for (const f of filas) {
    if (!f.fecha) continue;
    const clave = f.fecha.slice(0, 7);
    porMesTotal.set(clave, (porMesTotal.get(clave) ?? 0) + netaDeDocumento(f.tipo_documento, f.base_imponible));
  }
  const comparativa: FichaCliente['comparativa'] = [];
  const ref = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(ref.getFullYear(), ref.getMonth() - i, 1);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const clave = `${d.getFullYear()}-${mm}`;
    const clavePrevia = `${d.getFullYear() - 1}-${mm}`;
    const actual = porMesTotal.get(clave) ?? 0;
    const previo = porMesTotal.get(clavePrevia) ?? 0;
    comparativa.push({
      etiqueta: MESES[mm],
      actual,
      previo,
      titulo: `${MESES[mm]} ${d.getFullYear()}: ${Math.round(actual)} € · ${MESES[mm]} ${d.getFullYear() - 1}: ${Math.round(previo)} €`,
    });
  }

  return {
    cliente: {
      id: c.id,
      nombre: c.nombre,
      codigoErp: c.codigo_erp,
      cif: c.cif,
      nombreFiscal: c.nombre_fiscal,
      direccion: c.direccion,
      poblacion: c.poblacion,
      provincia: c.provincia,
      pais: c.pais_facturacion,
      telefono: c.telefono,
      email: c.email,
      personaContacto: c.persona_contacto,
      formaPago: c.forma_pago,
      tarifaCodigo: c.tarifa_codigo,
      diasPago: c.dias_pago,
      riesgoConcedido: c.riesgo_concedido,
      riesgoActual: c.riesgo_actual,
      observaciones: c.observaciones,
      descuento1: c.descuento_1 === null ? null : Number(c.descuento_1),
      descuento2: c.descuento_2 === null ? null : Number(c.descuento_2),
      descuento3: c.descuento_3 === null ? null : Number(c.descuento_3),
      descuento4: c.descuento_4 === null ? null : Number(c.descuento_4),
      estado: c.estado,
      fechaPrimerPedido: c.fecha_primer_pedido,
      comercial: (comercialRes.data as { nombre?: string } | null)?.nombre ?? null,
      grupo: (grupoRes.data as { nombre?: string } | null)?.nombre ?? null,
    },
    anio,
    neta,
    netaPrevio,
    deltaPct: netaPrevio > 0 ? ((neta - netaPrevio) / netaPrevio) * 100 : null,
    facturas: facturasN,
    ticketMedio: facturasN > 0 ? neta / facturasN : 0,
    unidades,
    saldo,
    vencido,
    dsoDias,
    historico,
    comparativa,
    topArticulos,
    ultimasFacturas: ultimas,
  };
}