import { createClient } from '@/lib/supabase/server';
import { hoyISO } from '@/lib/fechas';
import { getUsuario } from '@/lib/datos/role';

export type ItemDia = {
  id: string;
  tipo: 'reunion' | 'aviso' | 'pedido';
  empresa: string | null;
  hora: string | null;
  titulo: string;
  cliente: string | null;
  clienteId: string | null;
  detalle: string | null;
  importe: number | null;
};

export type MiDiaHoy = {
  fecha: string;
  comercial: string | null;
  pendientes: ItemDia[];
  hechos: ItemDia[];
};

const ORDEN_TIPO = { reunion: 0, aviso: 1, pedido: 2 } as const;

/** Lo que el comercial tiene hoy y lo que ya ha cerrado hoy. */
export async function getMiDiaHoy(): Promise<MiDiaHoy | null> {
  const usuario = await getUsuario();
  if (!usuario) return null;

  const supabase = createClient();
  const hoy = hoyISO();

  const { data: comercial } = usuario.comercialId
    ? await supabase.from('comerciales').select('nombre').eq('id', usuario.comercialId).maybeSingle()
    : { data: null };
  const inicioHoy = `${hoy}T00:00:00`;

  const [agendaHoy, agendaHecha, avisosPend, avisosHechos, pedidosHoy] = await Promise.all([
    supabase
      .from('agenda')
      .select('id, hora, titulo, cliente_id, empresa_id, notas')
      .eq('fecha', hoy)
      .eq('completada', false)
      .order('hora', { ascending: true }),
    supabase
      .from('agenda')
      .select('id, hora, titulo, cliente_id, empresa_id, notas')
      .eq('completada', true)
      .gte('completada_at', inicioHoy)
      .order('completada_at', { ascending: false }),
    supabase
      .from('clientes_alertas')
      .select('id, titulo, nota, cliente_id, empresa_id, recordar_hasta')
      .eq('resuelta', false)
      .lte('recordar_hasta', hoy)
      .order('recordar_hasta', { ascending: true }),
    supabase
      .from('clientes_alertas')
      .select('id, titulo, nota, cliente_id, empresa_id')
      .eq('resuelta', true)
      .gte('resuelta_at', inicioHoy)
      .order('resuelta_at', { ascending: false }),
    supabase
      .from('pedidos')
      .select('id, numero_erp, serie, cliente_nombre, cliente_id, importe, empresa_id')
      .eq('estado', 'pendiente')
      .eq('fecha_prometida', hoy)
      .order('numero_erp', { ascending: true }),
  ]);

  type FilaAgenda = { id: string; hora: string | null; titulo: string; cliente_id: string | null; empresa_id: string | null; notas: string | null };
  type FilaAviso = { id: string; titulo: string; nota: string | null; cliente_id: string | null; empresa_id: string | null };
  type FilaPedido = {
    id: string;
    numero_erp: string | null;
    serie: string | null;
    cliente_nombre: string | null;
    cliente_id: string | null;
    importe: number | null;
    empresa_id: string | null;
  };

  const agendas = [...((agendaHoy.data ?? []) as FilaAgenda[]), ...((agendaHecha.data ?? []) as FilaAgenda[])];
  const avisos = [...((avisosPend.data ?? []) as FilaAviso[]), ...((avisosHechos.data ?? []) as FilaAviso[])];
  const pedidos = (pedidosHoy.data ?? []) as FilaPedido[];

  // Nombres de cliente y código de empresa, en consultas aparte (sin datos anidados).
  const clienteIds = [...new Set([...agendas, ...avisos, ...pedidos].map((x) => x.cliente_id).filter(Boolean))] as string[];
  const empresaIds = [...new Set([...agendas, ...avisos, ...pedidos].map((x) => x.empresa_id).filter(Boolean))] as string[];

  const [clientesRes, empresasRes] = await Promise.all([
    clienteIds.length
      ? supabase.from('clientes').select('id, nombre').in('id', clienteIds)
      : Promise.resolve({ data: [] as { id: string; nombre: string }[] }),
    empresaIds.length
      ? supabase.from('empresas').select('id, codigo').in('id', empresaIds)
      : Promise.resolve({ data: [] as { id: string; codigo: string }[] }),
  ]);

  const nombreCliente = new Map(((clientesRes.data ?? []) as { id: string; nombre: string }[]).map((c) => [c.id, c.nombre]));
  const codigoEmpresa = new Map(((empresasRes.data ?? []) as { id: string; codigo: string }[]).map((e) => [e.id, e.codigo]));

  const itemReunion = (a: FilaAgenda): ItemDia => ({
    id: a.id,
    tipo: 'reunion',
    empresa: a.empresa_id ? codigoEmpresa.get(a.empresa_id) ?? null : null,
    hora: a.hora,
    titulo: a.titulo,
    cliente: a.cliente_id ? nombreCliente.get(a.cliente_id) ?? null : null,
    clienteId: a.cliente_id,
    detalle: a.notas,
    importe: null,
  });

  const itemAviso = (a: FilaAviso): ItemDia => ({
    id: a.id,
    tipo: 'aviso',
    empresa: a.empresa_id ? codigoEmpresa.get(a.empresa_id) ?? null : null,
    hora: null,
    titulo: a.titulo,
    cliente: a.cliente_id ? nombreCliente.get(a.cliente_id) ?? null : null,
    clienteId: a.cliente_id,
    detalle: a.nota,
    importe: null,
  });

  const itemPedido = (p: FilaPedido): ItemDia => ({
    id: p.id,
    tipo: 'pedido',
    empresa: p.empresa_id ? codigoEmpresa.get(p.empresa_id) ?? null : null,
    hora: null,
    titulo: `Pedido ${p.serie ? `${p.serie}/` : ''}${p.numero_erp ?? ''}`,
    cliente: p.cliente_nombre,
    clienteId: p.cliente_id,
    detalle: 'Entrega prevista hoy',
    importe: p.importe === null ? null : Number(p.importe),
  });

  const orden = (a: ItemDia, b: ItemDia) => {
    if (a.hora && b.hora) return a.hora.localeCompare(b.hora);
    if (a.hora) return -1;
    if (b.hora) return 1;
    return ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo];
  };

  return {
    fecha: hoy,
    comercial: (comercial as { nombre: string } | null)?.nombre ?? null,
    pendientes: [
      ...((agendaHoy.data ?? []) as FilaAgenda[]).map(itemReunion),
      ...((avisosPend.data ?? []) as FilaAviso[]).map(itemAviso),
      ...pedidos.map(itemPedido),
    ].sort(orden),
    hechos: [
      ...((agendaHecha.data ?? []) as FilaAgenda[]).map(itemReunion),
      ...((avisosHechos.data ?? []) as FilaAviso[]).map(itemAviso),
    ].sort(orden),
  };
}
