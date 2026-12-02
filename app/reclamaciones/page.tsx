import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { getEmpresaPorCodigo } from '@/lib/datos/facturacion';
import { getReclamaciones } from '@/lib/datos/reclamaciones';
import ReclamacionesPanel from '@/components/ReclamacionesPanel';

export default async function ReclamacionesPage() {
  const cookieStore = cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://dgbxualxhrbbqglvxtxq.supabase.co',
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_0GvTeBiMy4pbE6hZGn5eaw_2xa3W-bi',
    { cookies: { getAll() { return cookieStore.getAll(); }, setAll() {} } },
  );

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return <p>No autenticado.</p>;

  const { data: perfil } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  const rol = (perfil as { role: string | null } | null)?.role ?? null;
  const puedeVer = rol === 'admin' || rol === 'direccion' || rol === 'comercial';
  const puedeBorrar = rol === 'admin' || rol === 'direccion';

  const codigoEmpresa = cookieStore.get('sfb_empresa')?.value ?? 'SF';
  const empresa = await getEmpresaPorCodigo(codigoEmpresa);

  return (
    <div>
      <p className="breadcrumb">Reclamaciones</p>
      <h1>Reclamaciones</h1>
      {!puedeVer ? (
        <div className="card">
          <h2>Acceso restringido</h2>
          <p style={{ color: 'var(--muted)' }}>
            Tu rol actual es <strong>{rol ?? 'sin rol'}</strong>. Esta sección la pueden usar
            {` `}comerciales, admin y dirección. Si necesitas acceso, pídelo al administrador.
          </p>
        </div>
      ) : (
        <PanelCargado codigoEmpresa={codigoEmpresa} empresaId={empresa.id} empresaNombre={empresa.nombre} puedeBorrar={puedeBorrar} />
      )}
    </div>
  );
}

async function PanelCargado({
  codigoEmpresa,
  empresaId,
  empresaNombre,
  puedeBorrar,
}: {
  codigoEmpresa: string;
  empresaId: string;
  empresaNombre: string;
  puedeBorrar: boolean;
}) {
  const data = await getReclamaciones(codigoEmpresa);
  return (
    <>
      <p style={{ color: 'var(--muted)', maxWidth: 820 }}>
        Registro de reclamaciones de <strong>{empresaNombre}</strong>. Sustituye el Excel: altas y
        edición a mano con foto. Cuando se conecte el buzón <code>incidencias@…</code>, las nuevas
        reclamaciones podrán entrar solas.
      </p>
      <ReclamacionesPanel
        empresaId={empresaId}
        reclamaciones={data.reclamaciones}
        clientes={data.clientes}
        articulos={data.articulos}
        puedeBorrar={puedeBorrar}
      />
    </>
  );
}
