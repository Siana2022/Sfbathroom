import Link from 'next/link';

/** Búsqueda por nombre de cliente. Mantiene la pestaña de empresa si la hay. */
export default function BuscadorClientes({ q, empresa }: { q?: string; empresa?: string | null }) {
  const volver = empresa ? `/clientes?empresa=${empresa}` : '/clientes';
  return (
    <form
      method="get"
      action="/clientes"
      style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '0 0 14px', flexWrap: 'wrap' }}
    >
      {empresa ? <input type="hidden" name="empresa" value={empresa} /> : null}
      <input
        type="search"
        name="q"
        defaultValue={q ?? ''}
        placeholder="Buscar cliente por nombre…"
        style={{ maxWidth: 320 }}
        aria-label="Buscar cliente por nombre"
      />
      <button type="submit" className="boton boton-primario">Buscar</button>
      {q ? <Link href={volver} className="boton">Limpiar</Link> : null}
      {q ? (
        <span style={{ fontSize: 13, color: 'var(--muted)' }}>
          Mostrando solo los clientes que coinciden: los KPIs y las tablas están acotados a ellos.
        </span>
      ) : null}
    </form>
  );
}
