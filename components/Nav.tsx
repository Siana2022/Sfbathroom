'use client';
import { Fragment, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { bloquesVisibles, otrosModulos } from '@/lib/bloques';

export default function Nav({ userEmail, rol }: { userEmail?: string; rol?: string }) {
  const esComercial = rol === 'comercial';
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();
  const [abierto, setAbierto] = useState(false);

  // Cerrar el menú al navegar a otra página (solo afecta al móvil).
  useEffect(() => {
    setAbierto(false);
  }, [pathname]);

  async function cerrarSesion() {
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  }

  function activo(href: string) {
    if (href === '/') return pathname === '/' ? 'activo' : '';
    return pathname === href || pathname.startsWith(`${href}/`) ? 'activo' : '';
  }

  return (
    <nav className="sidebar">
      <div className="sidebar-marca">
        <span className="sidebar-logo">SF</span>
        <span className="sidebar-marca-txt">
          <b>Bathroom</b>
          <span>Cuadro mando comercial</span>
        </span>
        <button
          type="button"
          className="nav-toggle"
          aria-label={abierto ? 'Cerrar menú' : 'Abrir menú'}
          aria-expanded={abierto}
          onClick={() => setAbierto((v) => !v)}
        >
          {abierto ? '✕' : '☰'}
        </button>
      </div>

      <div className={`nav-links${abierto ? ' abierto' : ''}`} onClick={() => setAbierto(false)}>
      {/* El comercial trabaja desde la agenda: va la primera del menú. */}
      {esComercial && (
        <Link key="/agenda" href="/agenda" className={activo('/agenda')}>
          Mi agenda
        </Link>
      )}
      <Link key="/" href="/" className={activo('/')}>
        {esComercial ? 'Mi día' : 'Resumen'}
      </Link>
      {esComercial && (
        <>
          <p className="nav-group">Mi trabajo</p>
          <Link key="/clientes" href="/clientes" className={activo('/clientes')}>
            Clientes
          </Link>
          <Link key="/pedidos" href="/pedidos" className={activo('/pedidos')}>
            Ofertas y pedidos
          </Link>
          <Link key="/alertas-comercial" href="/alertas-comercial" className={activo('/alertas-comercial')}>
            Mis alertas
          </Link>
          <Link key="/reclamaciones" href="/reclamaciones" className={activo('/reclamaciones')}>
            Reclamaciones
          </Link>
        </>
      )}

      {!esComercial && (
        <Link key="/mi-panel" href="/mi-panel" className={activo('/mi-panel')}>
          Mi panel
        </Link>
      )}

      {['admin','direccion','comercial'].includes(rol ?? '') && (
        <Link key="/marketing/campanas" href="/marketing/campanas" className={activo('/marketing/campanas')}>
          Email marketing
        </Link>
      )}

      {!esComercial && <p className="nav-group">Cuadro mando comercial</p>}
      {!esComercial && bloquesVisibles.map((b) => (
        <Fragment key={b.slug}>
          {b.slug === '/alertas' && ['admin', 'direccion'].includes(rol ?? '') && (
            <Link href="/reclamaciones" className={activo('/reclamaciones')}>
              Reclamaciones
            </Link>
          )}
          <Link href={b.slug} className={activo(b.slug)}>
            <span className="nav-numero">{b.numero}</span> {b.titulo}
          </Link>
        </Fragment>
      ))}
      {['admin', 'direccion'].includes(rol ?? '') && (
        <Link key="/ranking" href="/ranking" className={activo('/ranking')}>
          Ranking de comerciales
        </Link>
      )}
      {!esComercial && (
        <>
          <Link key="/cuadros" href="/cuadros" className={activo('/cuadros')}>
            Vistas por perfil y cadencia
          </Link>
          <Link key="/configuracion" href="/configuracion" className={activo('/configuracion')}>
            Configuración de umbrales
          </Link>
          <Link key="/documentos" href="/documentos" className={activo('/documentos')}>
            Documentos origen (drill-down)
          </Link>
        </>
      )}

      {!esComercial && <p className="nav-group">Otros módulos</p>}
      {!esComercial && otrosModulos.map((m) => (
        <Link key={m.slug} href={m.slug} className={activo(m.slug)}>
          {m.titulo}
        </Link>
      ))}
      {!esComercial && (
        <>
          {['admin', 'direccion'].includes(rol ?? '') && (
            <Link key="/interacciones/pendientes" href="/interacciones/pendientes" className={activo('/interacciones/pendientes')}>
              Interacciones pendientes
            </Link>
          )}
          <Link key="/admin" href="/admin" className={activo('/admin')}>
            Administración
          </Link>
          <Link key="/datos" href="/datos" className={activo('/datos')}>
            Edición de datos
          </Link>
        </>
      )}

      <Link key="/mi-cuenta" href="/mi-cuenta" className={activo('/mi-cuenta')}>
        Mi cuenta
      </Link>

      {userEmail && (
        <div className="sidebar-usuario">
          <span>{userEmail}</span>
          <button className="logout" onClick={cerrarSesion}>
            Cerrar sesión
          </button>
        </div>
      )}
      </div>
    </nav>
  );
}