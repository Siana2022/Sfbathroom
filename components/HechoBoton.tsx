'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

/** Marca como hecho un elemento del día: una reunión o un aviso de seguimiento. */
export default function HechoBoton({ tipo, id }: { tipo: 'reunion' | 'aviso'; id: string }) {
  const supabase = createClient();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function marcar() {
    startTransition(async () => {
      const ahora = new Date().toISOString();
      const res =
        tipo === 'reunion'
          ? await supabase.from('agenda').update({ completada: true, completada_at: ahora }).eq('id', id)
          : await supabase.from('clientes_alertas').update({ resuelta: true, resuelta_at: ahora }).eq('id', id);
      if (res.error) setError(res.error.message);
      else router.refresh();
    });
  }

  return (
    <span>
      <button type="button" className="boton boton-primario" onClick={marcar} disabled={pending}>
        {pending ? '…' : 'Hecho'}
      </button>
      {error ? <span style={{ color: 'var(--rojo)', fontSize: 12, marginLeft: 6 }}>{error}</span> : null}
    </span>
  );
}
