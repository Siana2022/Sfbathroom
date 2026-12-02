import { createClient } from '@/lib/supabase/server';
import { getEmpresaPorCodigo } from './facturacion';

export type Reclamacion = {
  id: string;
  empresa_id: string;
  num_reclamacion: string | null;
  cliente_id: string | null;
  cliente_nombre: string | null;
  num_reclamacion_cliente: string | null;
  situacion: string | null;
  codigo: string | null;
  articulo_id: string | null;
  producto: string | null;
  motivo: string | null;
  foto_path: string | null;
  decision: string | null;
  cantidad: number | null;
  reposicion_abono: string | null;
  fecha: string | null;
  origen: string;
  creado_en: string;
  // derivados (no son columnas)
  cliente_label?: string | null;
  foto_url?: string | null;
};

export type OpcionSel = { id: string; nombre: string };
export type OpcionArticulo = OpcionSel & { codigo: string | null };

export type ReclamacionesData = {
  reclamaciones: Reclamacion[];
  clientes: OpcionSel[];
  articulos: OpcionArticulo[];
};

export async function getReclamaciones(codigoEmpresa: string): Promise<ReclamacionesData> {
  const supabase = createClient();
  const empresa = await getEmpresaPorCodigo(codigoEmpresa);

  const { data: filas } = await supabase
    .from('reclamaciones')
    .select('*, clientes(nombre)')
    .eq('empresa_id', empresa.id)
    .order('fecha', { ascending: false })
    .order('creado_en', { ascending: false });

  const reclamaciones: Reclamacion[] = [];
  for (const r of (filas ?? []) as Array<Record<string, unknown> & { clientes?: { nombre?: string } | null }>) {
    let foto_url: string | null = null;
    if (r.foto_path) {
      const { data } = await supabase.storage
        .from('reclamaciones')
        .createSignedUrl(String(r.foto_path), 3600);
      foto_url = data?.signedUrl ?? null;
    }
    reclamaciones.push({
      ...(r as unknown as Reclamacion),
      cliente_label: r.clientes?.nombre ?? (r.cliente_nombre as string | null) ?? null,
      foto_url,
    });
  }

  // Maestros globales para los selectores (clientes no llevan empresa_id; son globales).
  const { data: cli } = await supabase.from('clientes').select('id, nombre').order('nombre');
  const clientes: OpcionSel[] = ((cli ?? []) as Array<{ id: string; nombre: string }>).map((c) => ({
    id: c.id,
    nombre: c.nombre,
  }));

  const { data: art } = await supabase
    .from('articulos')
    .select('id, nombre, codigo_erp')
    .order('nombre');
  const articulos: OpcionArticulo[] = (
    (art ?? []) as Array<{ id: string; nombre: string; codigo_erp: string | null }>
  ).map((a) => ({ id: a.id, nombre: a.nombre, codigo: a.codigo_erp }));

  return { reclamaciones, clientes, articulos };
}
