'use client';

import { useEffect, useState } from 'react';

/**
 * Aviso amable para instalar la PWA en el móvil.
 *
 * - Android/Chrome: captura el evento `beforeinstallprompt` y muestra un botón
 *   «Instalar» que lanza el diálogo nativo del sistema.
 * - iPhone/iPad (Safari no soporta ese evento): muestra una pista para añadir
 *   la app a la pantalla de inicio desde el menú Compartir.
 * - Si la app ya está instalada (abierta en modo «app»), no muestra nada.
 * - Si el usuario lo cierra, lo recuerda y no vuelve a molestar.
 */

type EventoInstalacion = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const CLAVE_OCULTO = 'sfb_instalar_oculto';

export default function InstalarApp() {
  const [evento, setEvento] = useState<EventoInstalacion | null>(null);
  const [esIOS, setEsIOS] = useState(false);
  const [navegadorIOS, setNavegadorIOS] = useState<'safari' | 'otro'>('safari');
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Ya instalada / abierta como app → no mostrar nada.
    const yaInstalada =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (yaInstalada) return;

    // ¿El usuario ya lo descartó antes?
    try {
      if (localStorage.getItem(CLAVE_OCULTO) === '1') return;
    } catch {
      /* localStorage no disponible: seguimos sin recordar */
    }

    // iPhone/iPad: no hay botón de instalar, mostramos una pista.
    const esApple = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    if (esApple) {
      // En iOS solo Safari instala la web como app: en Chrome/Firefox/Edge es un
      // simple acceso que abre dentro del navegador, sin pantalla completa ni push.
      const otro = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(window.navigator.userAgent);
      setNavegadorIOS(otro ? 'otro' : 'safari');
      setEsIOS(true);
      setVisible(true);
      return;
    }

    // Android/Chrome: capturamos el evento del sistema.
    const alPreparar = (e: Event) => {
      e.preventDefault(); // evita el aviso nativo para mostrar el nuestro
      setEvento(e as EventoInstalacion);
      setVisible(true);
    };
    const alInstalar = () => cerrar();

    window.addEventListener('beforeinstallprompt', alPreparar);
    window.addEventListener('appinstalled', alInstalar);
    return () => {
      window.removeEventListener('beforeinstallprompt', alPreparar);
      window.removeEventListener('appinstalled', alInstalar);
    };
  }, []);

  function cerrar() {
    setVisible(false);
    try {
      localStorage.setItem(CLAVE_OCULTO, '1');
    } catch {
      /* sin localStorage: al menos se oculta en esta sesión */
    }
  }

  async function instalar() {
    if (!evento) return;
    try {
      await evento.prompt();
      await evento.userChoice;
    } catch {
      /* el usuario cerró el diálogo del sistema */
    }
    cerrar();
  }

  if (!visible) return null;

  return (
    <div role="dialog" aria-label="Instalar la aplicación" style={ESTILOS.caja}>
      <span aria-hidden style={{ fontSize: 22, lineHeight: 1 }}>📲</span>

      <div style={{ flex: 1, lineHeight: 1.35 }}>
        {esIOS && navegadorIOS === 'otro' ? (
          <>
            <strong>Para instalar la app en iPhone</strong>, ábrela en <strong>Safari</strong> y pulsa{' '}
            <strong>Compartir</strong> → <strong>«Añadir a pantalla de inicio»</strong>. Con Chrome no
            se instala a pantalla completa.
          </>
        ) : esIOS ? (
          <>
            <strong>Instala la app</strong>: pulsa <strong>Compartir</strong> y
            luego <strong>«Añadir a pantalla de inicio»</strong>.
          </>
        ) : (
          <>
            <strong>Instala la app</strong> en tu móvil para abrirla de un toque.
          </>
        )}
      </div>

      {!esIOS && evento && (
        <button type="button" onClick={instalar} style={ESTILOS.botonInstalar}>
          Instalar
        </button>
      )}
      <button type="button" onClick={cerrar} aria-label="Cerrar aviso" style={ESTILOS.botonCerrar}>
        ✕
      </button>
    </div>
  );
}

const ESTILOS: Record<string, React.CSSProperties> = {
  caja: {
    position: 'fixed',
    left: 12,
    right: 12,
    bottom: 'calc(12px + env(safe-area-inset-bottom))',
    zIndex: 1000,
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    maxWidth: 520,
    margin: '0 auto',
    padding: '12px 14px',
    background: '#111418',
    color: '#fff',
    borderRadius: 12,
    boxShadow: '0 8px 28px rgba(0,0,0,.28)',
    fontSize: 14,
  },
  botonInstalar: {
    flexShrink: 0,
    background: '#fff',
    color: '#111418',
    border: 'none',
    borderRadius: 8,
    padding: '8px 14px',
    fontWeight: 700,
    cursor: 'pointer',
  },
  botonCerrar: {
    flexShrink: 0,
    background: 'transparent',
    color: '#9aa0a6',
    border: 'none',
    fontSize: 16,
    lineHeight: 1,
    cursor: 'pointer',
    padding: 4,
  },
};
