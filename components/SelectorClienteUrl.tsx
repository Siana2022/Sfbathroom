'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import SelectorBuscable, { type OpcionBuscable } from '@/components/SelectorBuscable';

/**
 * Desplegable con búsqueda para elegir un cliente. Escribe el `cliente` en la URL,
 * que es el filtro que acota la página entera.
 */
export default function SelectorClienteUrl({
  opciones,
  valor,
  etiqueta = 'Cliente',
}: {
  opciones: OpcionBuscable[];
  valor: string | undefined;
  etiqueta?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  function setUrl(cliente: string | undefined) {
    const params = new URLSearchParams(sp.toString());
    if (cliente) params.set('cliente', cliente);
    else params.delete('cliente');
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <div style={{ maxWidth: 380, marginBottom: 14 }}>
      <SelectorBuscable
        opciones={opciones}
        valor={valor ?? ''}
        onChange={(id) => setUrl(id)}
        etiqueta={etiqueta}
        textoTodos="Todos los clientes"
        placeholder="Escribe para buscar un cliente…"
      />
    </div>
  );
}
