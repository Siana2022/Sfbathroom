import type { SupabaseClient } from '@supabase/supabase-js';
import { todasLasFilas, TAMANO_PAGINA } from '@/lib/datos/query';

export type FilaPresupuesto = {
  mes: number | null;
  cliente_id: string | null;
  comercial_id: string | null;
  familia_id: string | null;
  importe: number | null;
};

/**
 * Presupuesto de una empresa y ejercicio, paginado.
 *
 * La tabla se desglosa por mes × cliente × comercial × familia y pasa de 1.000
 * filas con facilidad; sin paginar, el presupuesto salía a la baja y el
 * cumplimiento se disparaba.
 */
export async function getPresupuesto(
  supabase: SupabaseClient,
  empresaId: string,
  anio: number,
): Promise<FilaPresupuesto[]> {
  return todasLasFilas<FilaPresupuesto>((desde) =>
    supabase
      .from('presupuesto')
      .select('mes, cliente_id, comercial_id, familia_id, importe')
      .eq('empresa_id', empresaId)
      .eq('ejercicio', anio)
      .range(desde, desde + TAMANO_PAGINA - 1),
  );
}
