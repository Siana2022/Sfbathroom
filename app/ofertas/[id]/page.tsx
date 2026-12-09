import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getOferta } from '@/lib/datos/ofertas';
import { eur, fecha, numero } from '@/lib/formato';

export const dynamic = 'force-dynamic';

export default async function OfertaPage({ params }: { params: { id: string } }) {
  const d = await getOferta(params.id);
  if (!d) notFound();

  const o = d.oferta;

  return (
    <div>
      <p className="breadcrumb">
        <Link href="/pedidos" className="enlace">Ofertas y pedidos</Link> · Oferta
      </p>
      <h1>
        {o.serie ?? ''} {o.numero ?? ''} · {o.nombreCliente ?? '—'}
      </h1>
      <p style={{ color: 'var(--muted)', maxWidth: 820 }}>
        {fecha(o.fecha)} · Estado: <strong>{o.situacion ?? o.estado ?? '—'}</strong>
        {o.caducidad ? ` · Válida hasta ${fecha(o.caducidad)}` : ''}
        {o.comercial ? ` · ${o.comercial}` : ''} · Cliente {o.codigoCliente ?? '—'} · {o.moneda ?? 'EUR'}
      </p>

      <ul className="grid-kpis">
        <li className="kpi"><span>Base</span><strong>{eur(o.base ?? 0)}</strong></li>
        <li className="kpi"><span>Total</span><strong>{eur(o.total ?? 0)}</strong></li>
        <li className="kpi"><span>Total documento</span><strong>{eur(o.totalDocumento ?? 0)}</strong></li>
        <li className="kpi"><span>Líneas</span><strong>{numero(d.lineas.length)}</strong></li>
      </ul>

      <div className="card">
        <h2>Qué ha pedido</h2>
        {d.lineas.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>Esta oferta no tiene líneas cargadas.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="tabla">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Código</th>
                  <th>Descripción</th>
                  <th className="td-num">Cantidad</th>
                  <th className="td-num">Precio</th>
                  <th className="td-num">Dto.</th>
                  <th className="td-num">Base</th>
                  <th className="td-num">Importe</th>
                </tr>
              </thead>
              <tbody>
                {d.lineas.map((l) => (
                  <tr key={l.id}>
                    <td>{l.numeroLinea ?? '—'}</td>
                    <td>{l.codigoArticulo ?? '—'}</td>
                    <td>{l.descripcion ?? '—'}</td>
                    <td className="td-num">{l.cantidad === null ? '—' : numero(l.cantidad)}</td>
                    <td className="td-num">{eur(l.precio ?? 0)}</td>
                    <td className="td-num">{l.descuento ? `${numero(l.descuento)} %` : '—'}</td>
                    <td className="td-num">{eur(l.base ?? 0)}</td>
                    <td className="td-num">{eur(l.importe ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
