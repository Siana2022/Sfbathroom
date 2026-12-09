import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient, hayServiceRole } from '@/lib/supabase/serviceRole';

export const dynamic = 'force-dynamic';

/** Fija una contraseña nueva a un usuario. Solo admin, con la clave de servicio. */
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });

  const { data: perfil } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  if ((perfil as { role: string | null } | null)?.role !== 'admin') {
    return NextResponse.json({ error: 'Solo un administrador puede cambiar contraseñas.' }, { status: 403 });
  }
  if (!hayServiceRole()) return NextResponse.json({ error: 'Falta SUPABASE_SERVICE_ROLE_KEY.' }, { status: 500 });

  const body = (await req.json().catch(() => ({}))) as { id?: string; password?: string };
  const id = String(body.id ?? '');
  const password = String(body.password ?? '');
  if (!id || password.length < 8) {
    return NextResponse.json({ error: 'La contraseña necesita al menos 8 caracteres.' }, { status: 400 });
  }

  const admin = createServiceClient();
  const { error } = await admin.auth.admin.updateUserById(id, { password });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
