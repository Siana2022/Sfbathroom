import Link from 'next/link';
import { cookies } from 'next/headers';
import { getUsuario } from '@/lib/datos/role';
import { getPedidosPanel, getPedidosPanelFusionado, type PedidoOperativo } from '@/lib/datos/pedidosPanel';
import SelectorClienteUrl from '@/components/SelectorClienteUrl';
import ChipsEmpresa from '@/components/ChipsEmpresa';
import type { SearchParams } from '@/lib/datos/filtros';
import { EMPRESAS_COMERCIAL, etiquetaEmpresaComercial } from '@/lib/empresas';
import { getOfertas, getComercialesOfertas, estadoOferta, type OfertaFila } from '@/lib/datos/ofertas';
import SelectorComercialUrl from '@/components/SelectorComercialUrl';
import { eur, fecha, numero } from '@/lib/formato';
import TablaOfertas from '@/components/TablaOfertas';
import { hoyISO, restarMeses } from '@/lib/fechas';
import Kpi from '@/components/Kpi';
import ObservacionPedido from '@/components/ObservacionPedido';
import { ANIO_ACTUAL } from '@/lib/ejercicio';

const ANIO = ANIO_ACTUAL;

/** Resumen de lo pedido: hasta 4 líneas y el resto como «+N». */
function Lineas({ lineas }: { lineas: PedidoOperativo['lineas'] }) {
  if (lineas.length === 0) return <span style={{ color: 'var(--muted)' }}>Sin detalle de líneas</span>;
  const visibles = lineas.slice(0, 4);
  return (
    <div style={{ fontSize: 12.5, lineHeight: 1.45 }}>
      {visibles.map((l, i) => (
        <div key={i}>
          {numero(l.cantidad)} × {l.descripcion || l.codigo || '—'}
        </div>
      ))}
      {lineas.length > visibles.length ? (
        <div style={{ color: 'var(--muted)' }}>+{lineas.length - visibles.length} líneas más</div>
      ) : null}
    </div>
  );
}

function Vacio({ children }: { children: string }) {
  return <p style={{ color: 'var(--muted)' }}>{children}</p>;
}


export default async function PedidosPage({ searchParams }: { searchParams: SearchParams }) {
  const usuario = await getUsuario();
  const esComercial = usuario?.rol === 'comercial';
  const clienteId = typeof searchParams?.cliente === 'string' ? searchParams.cliente : undefined;
  const empresaCookie = cookies().get('sfb_empresa')?.value ?? 'SF';

  // Chips del comercial: «Todas», «SF (+FUX)» y «DOT».
  const grupo = EMPRESAS_COMERCIAL.find((e) => e.codigo === searchParams?.empresa);
  const d = esComercial
    ? await getPedidosPanelFusionado(
        ANIO,
        { cliente: clienteId },
        grupo ? [...grupo.codigos] : undefined,
      )
    : await getPedidosPanel(empresaCookie, ANIO, { cliente: clienteId });

  // Las ofertas se acotan igual que los pedidos: chip de empresa o empresa de cabecera.
  const codigosOfertas = esComercial ? (grupo ? [...grupo.codigos] : undefined) : [empresaCookie];
  const comercialFiltro = !esComercial && typeof searchParams?.comercial === 'string' ? searchParams.comercial : undefined;
  const [ofertas, comercialesOpciones] = await Promise.all([
    getOfertas(ANIO, codigosOfertas, comercialFiltro),
    esComercial ? Promise.resolve([]) : getComercialesOfertas(codigosOfertas),
  ]);

  const conEmpresa = esComercial && d.pendientes.some((p) => p.empresa);

  const tablas = [
    {
      titulo: 'Pendientes de servir (sin fecha programada)',
      filas: d.pendientes,
      columnas: ['Cliente', 'Pedido', 'Fecha del pedido', 'Qué han pedido'],
      render: (p: PedidoOperativo) => (
        <>
          <td>{p.cliente}</td>
          <td>{p.numero}</td>
          <td>{fecha(p.fecha)}</td>
          <td><Lineas lineas={p.lineas} /></td>
        </>
      ),
    },
    {
      titulo: 'Con fecha de entrega programada',
      filas: d.programados,
      columnas: ['Cliente', 'Pedido', 'Fecha del pedido', 'Entrega prevista', 'Qué han pedido'],
      render: (p: PedidoOperativo) => (
        <>
          <td>{p.cliente}</td>
          <td>{p.numero}</td>
          <td>{fecha(p.fecha)}</td>
          <td>{fecha(p.fechaPrometida)}</td>
          <td><Lineas lineas={p.lineas} /></td>
        </>
      ),
    },
  ];

  const estado = (o: OfertaFila) => estadoOferta(o);
  const pendientes = ofertas.filas.filter((o) => !estado(o).cerrada);
  const cerradas = ofertas.filas.filter((o) => estado(o).cerrada);

  // En la vista principal solo los últimos 4 meses; el resto, en /pedidos/ofertas.
  const corte = restarMeses(hoyISO(), 4);
  const recientes = (filas: OfertaFila[]) => filas.filter((o) => (o.fecha ?? '') >= corte);
  const pendientesVista = recientes(pendientes);
  const cerradasVista = recientes(cerradas);

  const queryVerTodas = new URLSearchParams();
  if (grupo) queryVerTodas.set('empresa', grupo.codigo);
  if (searchParams?.comercial && typeof searchParams.comercial === 'string') {
    queryVerTodas.set('comercial', searchParams.comercial);
  }
  const verTodas = `/pedidos/ofertas${queryVerTodas.toString() ? `?${queryVerTodas}` : ''}`;
  const soloPendientes = pendientes.filter((o) => (o.estado ?? '').toUpperCase() !== 'AC');
  const aceptadas = pendientes.filter((o) => (o.estado ?? '').toUpperCase() === 'AC');
  const servidas = cerradas.filter((o) => (o.situacion ?? '').toUpperCase().includes('SERVID'));
  const rechazadas = cerradas.filter((o) => !(o.situacion ?? '').toUpperCase().includes('SERVID'));
  const suma = (filas: OfertaFila[]) => filas.reduce((s, o) => s + (o.total ?? 0), 0);
  const importeVivas = suma(pendientes);
  const importePendientes = suma(soloPendientes);
  const importeAceptadas = suma(aceptadas);
  const importeServidas = suma(servidas);
  const importeRechazadas = suma(rechazadas);

  return (
    <div>
      <p className="breadcrumb">Cuadro mando comercial · Bloque 2</p>
      <h1>Ofertas y pedidos</h1>
      <p style={{ color: 'var(--muted)', maxWidth: 760 }}>
        Todo lo que está pendiente de servir de {d.empresa.nombre}: lo que aún no tiene fecha, lo que
        está programado y lo que ya va fuera de plazo.
      </p>

      {esComercial ? (
        <ChipsEmpresa
          actual={grupo ? grupo.codigo : null}
          searchParams={searchParams}
          ruta="/pedidos"
          comercial
        />
      ) : null}

      <SelectorClienteUrl valor={clienteId} />

      {esComercial ? null : <SelectorComercialUrl opciones={comercialesOpciones} valor={comercialFiltro} />}

      <div className="card">
        <h2>Ofertas {ANIO}</h2>
        <p style={{ color: 'var(--muted)', marginTop: 0, fontSize: 13 }}>
          Presupuestos del año. Pulsa «Abrir» para ver lo que pidió el cliente.
          {esComercial ? ' Se incluyen las tuyas y las de tus clientes.' : ''}
        </p>

        <ul className="grid-kpis">
          <Kpi etiqueta="Ofertas vivas" valor={numero(pendientes.length)} nota={eur(importeVivas)} />
          <Kpi etiqueta="Pendientes" valor={numero(soloPendientes.length)} nota={eur(importePendientes)} />
          <Kpi etiqueta="Aceptadas sin servir" valor={numero(aceptadas.length)} nota={eur(importeAceptadas)} />
          <Kpi etiqueta="Servidas" valor={numero(servidas.length)} nota={eur(importeServidas)} />
          <Kpi etiqueta="Rechazadas y anuladas" valor={numero(rechazadas.length)} nota={eur(importeRechazadas)} />
        </ul>
      </div>

      <div className="card">
        <details open>
          <summary style={{ cursor: 'pointer', listStyle: 'none', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 16 }}>▸</span>
            <h2 style={{ margin: 0 }}>Ofertas pendientes · últimos 4 meses ({pendientesVista.length})</h2>
          </summary>
          <div style={{ marginTop: 12 }}>
            {pendientesVista.length === 0 ? (
              <p style={{ color: 'var(--muted)' }}>Sin ofertas pendientes en los últimos 4 meses.</p>
            ) : (
              <TablaOfertas filas={pendientesVista} esComercial={esComercial} />
            )}
            <p style={{ marginTop: 10 }}>
              <Link href={verTodas} className="boton">Ver todas las pendientes ({pendientes.length})</Link>
            </p>
          </div>
        </details>
      </div>

      <div className="card">
        <details>
          <summary style={{ cursor: 'pointer', listStyle: 'none', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 16 }}>▸</span>
            <h2 style={{ margin: 0 }}>Servidas, cerradas y anuladas · últimos 4 meses ({cerradasVista.length})</h2>
          </summary>
          <div style={{ marginTop: 12 }}>
            {cerradasVista.length === 0 ? (
              <p style={{ color: 'var(--muted)' }}>Sin ofertas cerradas en los últimos 4 meses.</p>
            ) : (
              <TablaOfertas filas={cerradasVista} esComercial={esComercial} />
            )}
            <p style={{ marginTop: 10 }}>
              <Link href={verTodas} className="boton">Ver todas las cerradas ({cerradas.length})</Link>
            </p>
          </div>
        </details>
      </div>

      <h2>Pedidos</h2>

      <ul className="grid-kpis">
        <Kpi
          etiqueta="Cartera pendiente"
          valor={eur(d.importePendiente)}
          nota={`${numero(d.pendientes.length + d.programados.length + d.fueraPlazo.length)} pedidos`}
        />
        <Kpi etiqueta="Con fecha programada" valor={eur(d.importeProgramado)} nota={`${numero(d.programados.length)} pedidos`} />
        <Kpi
          etiqueta="Fuera de plazo"
          valor={numero(d.fueraPlazo.length)}
          nota={`${eur(d.importeFueraPlazo)} en riesgo`}
        />
      </ul>

      {tablas.map((t) => (
        <div className="card" key={t.titulo}>
          <h2>{t.titulo} ({t.filas.length})</h2>
          {t.filas.length === 0 ? (
            <Vacio>No hay pedidos en esta situación.</Vacio>
          ) : (
            <table className="tabla">
              <thead>
                <tr>
                  {conEmpresa ? <th>Empresa</th> : null}
                  {t.columnas.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.filas.map((p) => (
                  <tr key={p.id}>
                    {conEmpresa ? <td><span className="badge">{etiquetaEmpresaComercial(p.empresa)}</span></td> : null}
                    {t.render(p)}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}

      <div className="card">
        <h2>Fuera de plazo de entrega ({d.fueraPlazo.length})</h2>
        {d.fueraPlazo.length === 0 ? (
          <Vacio>Ningún pedido pendiente ha pasado su fecha de entrega.</Vacio>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                {conEmpresa ? <th>Empresa</th> : null}
                <th>Cliente</th>
                <th>Pedido</th>
                <th>Fecha del pedido</th>
                <th>Entrega prevista</th>
                <th className="td-num">Días</th>
                <th>Qué han pedido</th>
                <th>Observación</th>
              </tr>
            </thead>
            <tbody>
              {d.fueraPlazo.map((p) => (
                <tr key={p.id}>
                  {conEmpresa ? <td><span className="badge">{etiquetaEmpresaComercial(p.empresa)}</span></td> : null}
                  <td>{p.cliente}</td>
                  <td>{p.numero}</td>
                  <td>{fecha(p.fecha)}</td>
                  <td>{fecha(p.fechaPrometida)}</td>
                  <td className="td-num" style={{ color: 'var(--rojo)', fontWeight: 600 }}>{p.diasRetraso}</td>
                  <td><Lineas lineas={p.lineas} /></td>
                  <td>
                    <ObservacionPedido pedidoId={p.id} empresaId={p.empresaId} observacion={p.observacion} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
