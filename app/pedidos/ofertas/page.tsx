import Link from 'next/link';
import { cookies } from 'next/headers';
import { getUsuario } from '@/lib/datos/role';
import { getOfertas, estadoOferta } from '@/lib/datos/ofertas';
import { EMPRESAS_COMERCIAL } from '@/lib/empresas';
import { createClient } from '@/lib/supabase/server';
import TablaOfertas from '@/components/TablaOfertas';
import type { SearchParams } from '@/lib/datos/filtros';

export const dynamic = 'force-dynamic';

/** Todas las ofertas del año, sin la ventana de 4 meses de la pantalla principal. */
export default async function OfertasTodasPage({ searchParams }: { searchParams: SearchParams }) {
  const usuario = await getUsuario();
  const esComercial = usuario?.rol === 'comercial';
  const empresaCookie = cookies().get('sfb_empresa')?.value ?? 'SF';
  const grupo = EMPRESAS_COMERCIAL.find((e) => e.codigo === searchParams?.empresa);
  const codigos = esComercial ? (grupo ? [...grupo.codigos] : undefined) : [empresaCookie];

  const ofertas = await getOfertas(new Date().getFullYear(), codigos);

  // Filtro por comercial heredado de la pantalla principal (por id).
  const comercialId = typeof searchParams?.comercial === 'string' ? searchParams.comercial : undefined;
  let nombreComercial: string | null = null;
  if (comercialId) {
    const supabase = createClient();
    const { data } = await supabase.from('comerciales').select('nombre').eq('id', comercialId).maybeSingle();
    nombreComercial = (data as { nombre: string | null } | null)?.nombre ?? null;
  }

  const filas = nombreComercial ? ofertas.filas.filter((o) => o.comercial === nombreComercial) : ofertas.filas;
  const pendientes = filas.filter((o) => !estadoOferta(o).cerrada);
  const cerradas = filas.filter((o) => estadoOferta(o).cerrada);

  return (
    <div>
      <p className="breadcrumb">
        <Link href="/pedidos" className="enlace">Ofertas y pedidos</Link> · Todas las ofertas
      </p>
      <h1>Todas las ofertas</h1>
      <p style={{ color: 'var(--muted)' }}>
        Ejercicio completo{nombreComercial ? ` · ${nombreComercial}` : ''} · {filas.length} ofertas.
      </p>

      <div className="card">
        <h2>Pendientes ({pendientes.length})</h2>
        {pendientes.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>Sin ofertas pendientes.</p>
        ) : (
          <TablaOfertas filas={pendientes} esComercial={esComercial} />
        )}
      </div>

      <div className="card">
        <h2>Servidas, cerradas y anuladas ({cerradas.length})</h2>
        {cerradas.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>Sin ofertas cerradas.</p>
        ) : (
          <TablaOfertas filas={cerradas} esComercial={esComercial} />
        )}
      </div>
    </div>
  );
}
