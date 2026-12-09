'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/** Selector de comercial que escribe `?comercial=` en la URL. */
export default function SelectorComercialUrl({
  opciones,
  valor,
}: {
  opciones: { id: string; nombre: string }[];
  valor: string | undefined;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  function set(valor: string) {
    const params = new URLSearchParams(sp.toString());
    if (valor) params.set('comercial', valor);
    else params.delete('comercial');
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <label className="campo-filtro" style={{ maxWidth: 380, marginBottom: 14, display: 'block' }}>
      <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Comercial</span>
      <select
        value={valor ?? ''}
        onChange={(e) => set(e.target.value)}
        style={{
          width: '100%',
          padding: '8px 12px',
          borderRadius: 8,
          border: '1px solid var(--border-2)',
          background: 'var(--panel)',
          color: 'var(--text)',
          fontFamily: 'inherit',
          fontSize: 14,
        }}
      >
        <option value="">Todos los comerciales</option>
        {opciones.map((o) => (
          <option key={o.id} value={o.id}>{o.nombre}</option>
        ))}
      </select>
    </label>
  );
}
