import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { EMPRESAS } from '@/lib/empresas';
import { getUsuario } from '@/lib/datos/role';
import { getClientesParaSelector } from '@/lib/datos/clientes';

export const dynamic = 'force-dynamic';

/**
 * Clientes para el desplegable con búsqueda, bajo demanda.
 *
 * Antes la página los traía todos en el render (hasta 3.500 filas) y eso se pagaba
 * en cada navegación. Ahora se piden la primera vez que se abre el selector.
 */
export async function GET() {
  const usuario = await getUsuario();
  if (!usuario) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });

  const codigos =
    usuario.rol === 'comercial'
      ? EMPRESAS.map((e) => e.codigo)
      : [cookies().get('sfb_empresa')?.value ?? 'SF'];

  const filas = await getClientesParaSelector(codigos);
  return NextResponse.json(filas, {
    headers: { 'Cache-Control': 'private, max-age=300' },
  });
}
