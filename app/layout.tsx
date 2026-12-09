import './globals.css';
import Nav from '@/components/Nav';
import Header from '@/components/Header';
import RegistrarPWA from '@/components/RegistrarPWA';
import InstalarApp from '@/components/InstalarApp';
import ChatIA from '@/components/ChatIA';
import { getSesion, getUsuario } from '@/lib/datos/role';

export const metadata = {
  title: 'sfbathroom · BI',
  description: 'Cuadros de mando de sfbathroom',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon-192.png', shortcut: '/icon-512.png', apple: '/apple-touch-icon.png' },
  applicationName: 'sfbathroom · BI',
  // iOS: abrir a pantalla completa como app (sin barra de Safari).
  appleWebApp: {
    capable: true,
    title: 'sfbathroom BI',
    statusBarStyle: 'default' as const,
  },
  formatDetection: { telephone: false },
};

export const viewport = {
  themeColor: '#ffffff',
  width: 'device-width',
  initialScale: 1,
  // Ocupa toda la pantalla, respetando la zona del notch en iPhone.
  viewportFit: 'cover' as const,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Se lee de la cookie verificada (getClaims): getUser() hace una llamada a Auth y,
  // si falla, la página se pintaba sin barra lateral.
  const [sesion, usuario] = await Promise.all([getSesion(), getUsuario()]);
  const user = sesion ? { email: sesion.email ?? '' } : null;
  const rol = usuario?.rol ?? undefined;

  return (
    <html lang="es">
      <body>
        <RegistrarPWA />
        {user ? (
          <div className="layout">
            <Nav userEmail={user.email} rol={rol} />
            <div className="cuerpo">
              <Header rol={rol} />
              <main className="content">{children}</main>
            </div>
            <ChatIA />
            <InstalarApp />
          </div>
        ) : (
          <main>{children}</main>
        )}
      </body>
    </html>
  );
}