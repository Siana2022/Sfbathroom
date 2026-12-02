import { cookies } from 'next/headers';
import { getCalidad } from '@/lib/datos/calidad';
import { parseFiltros, getOpcionesFiltros, type SearchParams } from '@/lib/datos/filtros';
import { decimal, eur, numero } from '@/lib/formato';
import Kpi from '@/components/Kpi';
import DescargarExcel from '@/components/DescargarExcel';
import Filtros from '@/components/Filtros';
import Aviso from '@/components/Aviso';
import { ANIO_ACTUAL } from '@/lib/ejercicio';
import { getRol, puedeVerMargenes } from '@/lib/datos/role';


const ANIO = ANIO_ACTUAL;

const TIPO_LABEL: Record<string, string> = {
  rotura_transporte: 'Rotura en transporte',
  defecto_fabricacion: 'Defecto de fabricación',
  error_pedido: 'Error de pedido',
  error_expedicion: 'Error de expedición',
  rechazo_comercial: 'Rechazo comercial',
};

export default async function CalidadPage({ searchParams }: { searchParams: SearchParams }) {
  const empresa = cookies().get('sfb_empresa')?.value ?? 'SF';
  const filtros = parseFiltros(searchParams);
  const opciones = await getOpcionesFiltros(empresa);
  const d = await getCalidad(empresa, ANIO, filtros);
  const verMargenes = puedeVerMargenes(await getRol());

  return (
    <div>
      <p className="breadcrumb">Cuadro mando comercial · Bloque 11</p>
      <h1>Calidad y devoluciones</h1>
      <p style={{ color: 'var(--muted)', maxWidth: 760 }}>
        Devoluciones sobre facturación e incidencias registradas por {d.empresa.nombre} en {d.anio}.
      </p>

      <Aviso tipo="info">
        Las <strong>devoluciones</strong> se calculan sobre los abonos reales de A3ERP. Las
        <strong> incidencias y reclamaciones</strong> son de registro manual (no vienen de A3ERP),
        por lo que aparecerán a cero mientras no se den de alta.
      </Aviso>

      <Filtros opciones={opciones} />

      <ul className="grid-kpis">
        <Kpi etiqueta="% de devoluciones" valor={d.devolucionPct === null ? '—' : `${decimal(d.devolucionPct)} %`} nota={`importe devuelto ${eur(d.importeDevoluciones)}`} />
        {verMargenes ? (
          <Kpi etiqueta="Margen perdido por devoluciones" valor={eur(d.margenPerdidoDevoluciones)} nota="importe devuelto menos coste recuperado" />
        ) : null}
        <Kpi etiqueta="Incidencias registradas" valor={numero(d.incidencias)} nota={`${d.abiertas} abiertas`} />
        <Kpi etiqueta="Plazo medio de resolución" valor={d.plazoMedioResolucion === null ? '—' : `${Math.round(d.plazoMedioResolucion)} días`} nota="de apertura a cierre (columna fecha_cierre)" />
      </ul>

      <div className="card">
        <h2>Devoluciones por referencia (top 10)</h2>
        {d.devolucionesArticulo.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>Sin abonos en el ejercicio.</p>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Referencia</th>
                <th className="td-num">Unidades</th>
                <th className="td-num">Importe devuelto</th>
              </tr>
            </thead>
            <tbody>
              {d.devolucionesArticulo.map((a) => (
                <tr key={a.articulo}>
                  <td>{a.articulo}</td>
                  <td className="td-num">{numero(a.unidades)}</td>
                  <td className="td-num">{eur(a.importe)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2>Devoluciones por familia</h2>
          <DescargarExcel
            nombre={`calidad-devoluciones-familia-${d.anio}`}
            columnas={['Familia', 'Unidades', 'Importe devuelto']}
            registros={d.devolucionesFamilia.map((f) => [f.familia, f.unidades, f.importe])}
          />
        </div>
        <table className="tabla">
          <thead>
            <tr>
              <th>Familia</th>
              <th className="td-num">Unidades</th>
              <th className="td-num">Importe devuelto</th>
            </tr>
          </thead>
          <tbody>
            {d.devolucionesFamilia.map((f) => (
              <tr key={f.familia}>
                <td>{f.familia}</td>
                <td className="td-num">{numero(f.unidades)}</td>
                <td className="td-num">{eur(f.importe)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Incidencias por estado</h2>
        {d.porEstado.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>Sin incidencias registradas.</p>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Estado</th>
                <th className="td-num">Incidencias</th>
              </tr>
            </thead>
            <tbody>
              {d.porEstado.map((e) => (
                <tr key={e.estado}>
                  <td>{e.estado}</td>
                  <td className="td-num">{numero(e.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2>Incidencias por motivo</h2>
          <DescargarExcel
            nombre={`calidad-incidencias-motivo-${d.anio}`}
            columnas={['Motivo', 'Incidencias', 'Importe']}
            registros={d.porTipo.map((t) => [TIPO_LABEL[t.tipo] ?? t.tipo, t.count, t.importe])}
          />
        </div>
        {d.porTipo.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>Sin incidencias registradas.</p>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Motivo</th>
                <th className="td-num">Incidencias</th>
                <th className="td-num">Importe</th>
              </tr>
            </thead>
            <tbody>
              {d.porTipo.map((t) => (
                <tr key={t.tipo}>
                  <td>{TIPO_LABEL[t.tipo] ?? t.tipo}</td>
                  <td className="td-num">{numero(t.count)}</td>
                  <td className="td-num">{eur(t.importe)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Clientes con más incidencias (top 5)</h2>
        {d.porCliente.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>Sin incidencias asociadas a cliente.</p>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Cliente</th>
                <th className="td-num">Incidencias</th>
                <th className="td-num">Importe</th>
              </tr>
            </thead>
            <tbody>
              {d.porCliente.map((c) => (
                <tr key={c.nombre}>
                  <td>{c.nombre}</td>
                  <td className="td-num">{numero(c.count)}</td>
                  <td className="td-num">{eur(c.importe)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}