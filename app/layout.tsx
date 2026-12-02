import './globals.css';
import Nav from '@/components/Nav';
import Header from '@/components/Header';
import RegistrarPWA from '@/components/RegistrarPWA';
import InstalarApp from '@/components/InstalarApp';
import ChatIA from '@/components/ChatIA';
import { createClient } from '@/lib/supabase/server';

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
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let rol: string | undefined;
  if (user) {
    const { data: perfil } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
    rol = perfil?.role ?? undefined;
  }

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