'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

/** Elimina una reunión de la agenda (con confirmación). */
export default function BotonEliminarReunion({ id, asunto }: { id: string; asunto: string }) {
  const supabase = createClient();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function eliminar() {
    if (!window.confirm(`¿Eliminar la reunión «${asunto}»? No se puede deshacer.`)) return;
    startTransition(async () => {
      const { error: e } = await supabase.from('agenda').delete().eq('id', id);
      if (e) setError(e.message);
      else router.refresh();
    });
  }

  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <button type="button" className="boton" onClick={eliminar} disabled={pending}>
        {pending ? '…' : 'Eliminar'}
      </button>
      {error ? <span style={{ color: 'var(--rojo)', fontSize: 12 }}>{error}</span> : null}
    </span>
  );
}
