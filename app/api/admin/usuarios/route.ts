import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient, hayServiceRole } from '@/lib/supabase/serviceRole';

async function soyAdmin(): Promise<boolean> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  const rol = (data as { role: string | null } | null)?.role;
  // Solo admin: dirección podía autopromocionarse a admin por este API.
  return rol === 'admin';
}

export async function POST(req: NextRequest) {
  if (!(await soyAdmin())) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });
  if (!hayServiceRole()) return NextResponse.json({ error: 'Falta SUPABASE_SERVICE_ROLE_KEY.' }, { status: 500 });

  const body = (await req.json().catch(() => ({}))) as {
    email?: string;
    password?: string;
    nombre?: string;
    rol?: string;
    comercialIds?: string[];
  };

  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  const rol = String(body.rol ?? 'comercial');
  if (!email.includes('@') || password.length < 8) {
    return NextResponse.json({ error: 'Email válido y contraseña de al menos 8 caracteres.' }, { status: 400 });
  }

  const admin = createServiceClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: String(body.nombre ?? '') || email },
  });
  if (error || !data.user) {
    return NextResponse.json({ error: error?.message ?? 'No se pudo crear el usuario.' }, { status: 400 });
  }

  const ids = Array.isArray(body.comercialIds) ? body.comercialIds.filter(Boolean) : [];
  const { error: e2 } = await admin
    .from('profiles')
    .upsert({
      id: data.user.id,
      role: rol,
      comercial_id: ids[0] ?? null,
      full_name: String(body.nombre ?? '') || email,
    });
  if (e2) return NextResponse.json({ error: e2.message }, { status: 400 });

  if (ids.length > 0) {
    const { error: e3 } = await admin
      .from('profiles_comerciales')
      .insert(ids.map((cid) => ({ profile_id: data.user!.id, comercial_id: cid })));
    if (e3) return NextResponse.json({ error: e3.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, id: data.user.id });
}

export async function PATCH(req: NextRequest) {
  if (!(await soyAdmin())) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });
  if (!hayServiceRole()) return NextResponse.json({ error: 'Falta SUPABASE_SERVICE_ROLE_KEY.' }, { status: 500 });

  const body = (await req.json().catch(() => ({}))) as {
    id?: string;
    rol?: string;
    comercialIds?: string[];
    email?: string;
  };
  if (!body.id) return NextResponse.json({ error: 'Falta el usuario.' }, { status: 400 });

  const admin = createServiceClient();

  // Cambio de correo de acceso (opcional).
  const email = String(body.email ?? '').trim().toLowerCase();
  if (email) {
    if (!email.includes('@')) return NextResponse.json({ error: 'Email no válido.' }, { status: 400 });
    const { error: eEmail } = await admin.auth.admin.updateUserById(body.id, { email, email_confirm: true });
    if (eEmail) return NextResponse.json({ error: eEmail.message }, { status: 400 });
  }

  const ids = Array.isArray(body.comercialIds) ? body.comercialIds.filter(Boolean) : [];
  const { error } = await admin
    .from('profiles')
    .update({ role: body.rol ?? null, comercial_id: ids[0] ?? null })
    .eq('id', body.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await admin.from('profiles_comerciales').delete().eq('profile_id', body.id);
  if (ids.length > 0) {
    const { error: e2 } = await admin
      .from('profiles_comerciales')
      .insert(ids.map((cid) => ({ profile_id: body.id as string, comercial_id: cid })));
    if (e2) return NextResponse.json({ error: e2.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}


export async function DELETE(req: NextRequest) {
  if (!(await soyAdmin())) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });
  if (!hayServiceRole()) return NextResponse.json({ error: 'Falta SUPABASE_SERVICE_ROLE_KEY.' }, { status: 500 });

  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!id) return NextResponse.json({ error: 'Falta el usuario.' }, { status: 400 });

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user?.id === id) {
    return NextResponse.json({ error: 'No puedes eliminar tu propio usuario.' }, { status: 400 });
  }

  const admin = createServiceClient();
  const { data: perfil } = await admin.from('profiles').select('role').eq('id', id).maybeSingle();
  if ((perfil as { role: string | null } | null)?.role === 'admin') {
    const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin');
    if ((count ?? 0) <= 1) {
      return NextResponse.json({ error: 'No puedes eliminar el último administrador.' }, { status: 400 });
    }
  }

  const { error } = await admin.auth.admin.deleteUser(id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
