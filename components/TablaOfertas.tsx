import Link from 'next/link';
import { eur, fecha } from '@/lib/formato';
import { estadoOferta, type OfertaFila } from '@/lib/datos/ofertas';

const COLOR_ESTADO: Record<string, string> = {
  ok: 'var(--verde, #2e7d32)',
  aviso: 'var(--naranja, #b26a00)',
  critico: 'var(--rojo, #c62828)',
  neutro: 'var(--muted)',
};

/** Etiqueta legible del estado de la oferta. */
function EstadoOfertaBadge({ estado, situacion }: { estado: string | null; situacion: string | null }) {
  const e = estadoOferta({ estado, situacion });
  return <span style={{ color: COLOR_ESTADO[e.tono], fontWeight: 600, whiteSpace: 'nowrap' }}>{e.texto}</span>;
}

/** Tabla de ofertas con sus totales. */
export default function TablaOfertas({ filas, esComercial }: { filas: OfertaFila[]; esComercial: boolean }) {
  const base = filas.reduce((s, o) => s + (o.base ?? 0), 0);
  const total = filas.reduce((s, o) => s + (o.total ?? 0), 0);
  const totalDoc = filas.reduce((s, o) => s + (o.totalDocumento ?? 0), 0);

  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="tabla">
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Serie</th>
            <th>Nº</th>
            <th>Cliente</th>
            <th>Estado</th>
            <th className="td-num">Base</th>
            <th className="td-num">Total</th>
            <th className="td-num">Total doc.</th>
            <th>Mon.</th>
            {esComercial ? null : <th>Comercial</th>}
            <th>Cód. cliente</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {filas.map((o) => (
            <tr key={o.id}>
              <td>{fecha(o.fecha)}</td>
              <td>{o.serie ?? '—'}</td>
              <td>{o.numero ?? '—'}</td>
              <td>{o.nombreCliente ?? '—'}</td>
              <td><EstadoOfertaBadge estado={o.estado} situacion={o.situacion} /></td>
              <td className="td-num">{eur(o.base ?? 0)}</td>
              <td className="td-num">{eur(o.total ?? 0)}</td>
              <td className="td-num">{eur(o.totalDocumento ?? 0)}</td>
              <td>{o.moneda ?? '—'}</td>
              {esComercial ? null : <td>{o.comercial ?? '—'}</td>}
              <td>{o.codigoCliente ?? '—'}</td>
              <td><Link href={`/ofertas/${o.id}`} className="boton">Abrir</Link></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan={5}>{filas.length} ofertas</th>
            <th className="td-num">{eur(base)}</th>
            <th className="td-num">{eur(total)}</th>
            <th className="td-num">{eur(totalDoc)}</th>
            <th colSpan={esComercial ? 3 : 4} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
