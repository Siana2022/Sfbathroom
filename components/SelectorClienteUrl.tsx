'use client';
import { useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import SelectorBuscable, { type OpcionBuscable } from '@/components/SelectorBuscable';

/**
 * Desplegable con búsqueda para elegir un cliente. Escribe el `cliente` en la URL,
 * que es el filtro que acota la página entera.
 *
 * Las opciones se cargan la primera vez que se abre, no en el render de la página:
 * son miles de clientes y no hacen falta hasta que el usuario busca.
 */
export default function SelectorClienteUrl({
  opciones,
  valor,
  etiqueta = 'Cliente',
}: {
  opciones?: OpcionBuscable[];
  valor: string | undefined;
  etiqueta?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  const [ops, setOps] = useState<OpcionBuscable[] | null>(opciones ?? null);
  const pedidas = useRef(false);

  function cargar() {
    if (ops || pedidas.current) return;
    pedidas.current = true;
    fetch('/api/clientes/opciones')
      .then((r) => (r.ok ? r.json() : []))
      .then((filas: OpcionBuscable[]) => setOps(filas))
      .catch(() => setOps([]));
  }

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
        opciones={ops ?? []}
        valor={valor ?? ''}
        onChange={(id) => setUrl(id)}
        etiqueta={etiqueta}
        textoTodos="Todos los clientes"
        placeholder={ops ? 'Escribe para buscar un cliente…' : 'Escribe para buscar (cargando…)'}
        onAbrir={cargar}
      />
    </div>
  );
}
