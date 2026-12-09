import Link from 'next/link';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { bloquesVisibles } from '@/lib/bloques';
import { getFacturacion, getEmpresaPorCodigo } from '@/lib/datos/facturacion';
import { getKpisPersonalizadosVistos } from '@/lib/datos/kpisVisibles';
import { getMiDiaTodas } from '@/lib/datos/miDia';
import { getMiDiaHoy } from '@/lib/datos/miDiaHoy';
import HechoBoton from '@/components/HechoBoton';
import { memo, memoDiario } from '@/lib/perf/memo';
import { decimal, eur, numero, pct } from '@/lib/formato';
import { FORMATOS } from '@/lib/datos/kpisCatalogo';
import Kpi from '@/components/Kpi';
import GraficoBarras, { type Barra } from '@/components/GraficoBarras';
import { ANIO_ACTUAL } from '@/lib/ejercicio';
import { esSfOFux, ETIQUETA_SF_FUX } from '@/lib/empresas';


const ANIO = ANIO_ACTUAL;
const NOMBRE_MES = ['', 'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

async function getResumenHoy(codigoEmpresa: string) {
  const supabase = createClient();
  const empresa = await getEmpresaPorCodigo(codigoEmpresa);
  const { data } = await supabase
    .from('resumenes')
    .select('texto, fecha, fuente')
    .eq('empresa_id', empresa.id)
    .order('fecha', { ascending: false })
    .limit(1);
  return data?.[0] ?? null;
}

async function getRolUsuario() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { rol: null, uid: null };
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  return { rol: data?.role ?? null, uid: user.id };
}

export default async function Home() {
  const empresa = cookies().get('sfb_empresa')?.value ?? 'SF';
  const [{ rol, uid }, mix] = await Promise.all([getRolUsuario(), getMiDiaTodas(ANIO)]);

  if (rol === 'comercial') {
    const [dia, mix] = await Promise.all([getMiDiaHoy(), getMiDiaTodas(ANIO)]);
    if (dia) {
      const total = dia.pendientes.length + dia.hechos.length;
      const avance = total > 0 ? (dia.hechos.length / total) * 100 : 0;
      // Para el comercial, SF y FUX son una sola empresa: se suman en una fila.
      const filasEmpresa = (mix?.empresas ?? [])
        .reduce<{ codigo: string; nombre: string; clientes: number; neta: number; objetivo: number; ranking: string; fusionada: boolean }[]>(
          (acc, e) => {
            const codigo = esSfOFux(e.empresa.codigo) ? 'SF' : e.empresa.codigo;
            const encontrada = acc.find((x) => x.codigo === codigo);
            if (encontrada) {
              encontrada.clientes += e.clientesCargo;
              encontrada.neta += e.neta;
              encontrada.objetivo += e.objetivo;
              encontrada.fusionada = true;
            } else {
              acc.push({
                codigo,
                nombre: codigo === 'SF' ? ETIQUETA_SF_FUX : e.empresa.nombre,
                clientes: e.clientesCargo,
                neta: e.neta,
                objetivo: e.objetivo,
                ranking: e.ranking ? `${e.ranking.posicion}º de ${e.ranking.total}` : '—',
                fusionada: false,
              });
            }
            return acc;
          },
          [],
        )
        .map((f) => ({
          ...f,
          cumplimiento: f.objetivo > 0 ? (f.neta / f.objetivo) * 100 : null,
          ranking: f.fusionada ? '—' : f.ranking,
        }));

      const fechaLarga = new Date(`${dia.fecha}T12:00:00`).toLocaleDateString('es-ES', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      });

      const fila = (i: (typeof dia.pendientes)[number], hecho: boolean) => (
        <tr key={`${i.tipo}-${i.id}`}>
          <td>{i.hora ? i.hora.slice(0, 5) : '—'}</td>
          <td>{i.empresa ? <span className="badge">{i.empresa}</span> : '—'}</td>
          <td>
            {i.clienteId ? (
              <Link href={`/clientes/${i.clienteId}`} className="enlace">{i.cliente ?? '—'}</Link>
            ) : (
              i.cliente ?? '—'
            )}
          </td>
          <td>
            <strong>{i.titulo}</strong>
            {i.detalle ? <div style={{ fontSize: 12, color: 'var(--muted)' }}>{i.detalle}</div> : null}
          </td>
          <td className="td-num">{i.importe === null ? '' : eur(i.importe)}</td>
          <td>
            {hecho ? (
              <span className="badge listo">hecho</span>
            ) : i.tipo === 'pedido' ? (
              <Link href="/pedidos" className="enlace">Ver pedido</Link>
            ) : (
              <HechoBoton tipo={i.tipo} id={i.id} />
            )}
          </td>
        </tr>
      );

      return (
        <div>
          <p className="breadcrumb">Mi día</p>
          <h1>Mi día · {dia.comercial ?? 'Comercial'}</h1>
          <p style={{ color: 'var(--muted)', maxWidth: 760, textTransform: 'capitalize' }}>{fechaLarga}</p>

          <ul className="grid-kpis">
            <Kpi etiqueta="Pendiente para hoy" valor={numero(dia.pendientes.length)} nota="reuniones, avisos y entregas" />
            <Kpi
              etiqueta="Hecho hoy"
              valor={numero(dia.hechos.length)}
              nota={total > 0 ? `${decimal(avance)} % del día` : 'nada todavía'}
            />
          </ul>

          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
              <h2 style={{ marginBottom: 6 }}>Avance del día</h2>
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>{dia.hechos.length} de {total} hechas</span>
            </div>
            <div style={{ height: 10, background: 'var(--border-2)', borderRadius: 999, overflow: 'hidden', maxWidth: 560 }}>
              <div style={{ height: '100%', width: `${Math.min(100, avance)}%`, background: 'var(--accent)' }} />
            </div>
          </div>

          <div className="card">
            <h2>Pendiente para hoy ({dia.pendientes.length})</h2>
            {dia.pendientes.length === 0 ? (
              <p style={{ color: 'var(--muted)' }}>No tienes nada pendiente para hoy.</p>
            ) : (
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Hora</th>
                    <th>Empresa</th>
                    <th>Cliente</th>
                    <th>Qué</th>
                    <th className="td-num">Importe</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>{dia.pendientes.map((i) => fila(i, false))}</tbody>
              </table>
            )}
          </div>

          <div className="card">
            <h2>Hecho hoy ({dia.hechos.length})</h2>
            {dia.hechos.length === 0 ? (
              <p style={{ color: 'var(--muted)' }}>Todavía no has cerrado nada hoy.</p>
            ) : (
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Hora</th>
                    <th>Empresa</th>
                    <th>Cliente</th>
                    <th>Qué</th>
                    <th className="td-num">Importe</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>{dia.hechos.map((i) => fila(i, true))}</tbody>
              </table>
            )}
          </div>

          {mix ? (
            <details style={{ marginTop: 18 }}>
              <summary style={{ cursor: 'pointer', color: 'var(--muted)', fontSize: 14, padding: '10px 0' }}>
                Resumen de cartera: facturación, objetivo y ranking por empresa
              </summary>
              <div className="card">
                <table className="tabla">
                  <thead>
                    <tr>
                      <th>Empresa</th>
                      <th className="td-num">Clientes</th>
                      <th className="td-num">Facturación</th>
                      <th className="td-num">Objetivo</th>
                      <th className="td-num">Cumplimiento</th>
                      <th className="td-num">Ranking</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filasEmpresa.map((e) => (
                      <tr key={e.codigo}>
                        <td><span className="badge">{e.codigo}</span> {e.nombre}</td>
                        <td className="td-num">{numero(e.clientes)}</td>
                        <td className="td-num">{eur(e.neta)}</td>
                        <td className="td-num">{e.objetivo > 0 ? eur(e.objetivo) : '—'}</td>
                        <td className="td-num">{e.cumplimiento === null ? '—' : `${decimal(e.cumplimiento)} %`}</td>
                        <td className="td-num">{e.ranking}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ) : null}

          <div className="card">
            <h2>Mi trabajo</h2>
            <div className="chips">
              <Link href="/agenda" className="chip bloque chip-enlace">Mi agenda</Link>
              <Link href="/clientes" className="chip bloque chip-enlace">Clientes</Link>
              <Link href="/pedidos" className="chip bloque chip-enlace">Pedidos</Link>
              <Link href="/alertas-comercial" className="chip bloque chip-enlace">Mis alertas</Link>
            </div>
          </div>
        </div>
      );
    }
  }

  const clave = uid ?? 'anon';
  const [d, kpisExtraTotal, resumen] = await Promise.all([
    memoDiario(`facturacion:${clave}:${empresa}:${ANIO}`, () => getFacturacion(empresa, ANIO)),
    memoDiario(`kpis:${clave}:${empresa}`, () => getKpisPersonalizadosVistos(empresa)),
    getResumenHoy(empresa),
  ]);
  const MAX_KPI_PORTADA = 8;
  const kpisExtra = kpisExtraTotal.slice(0, MAX_KPI_PORTADA);
  const delta = d.netaPrevioTotal > 0 ? pct(((d.neta - d.netaPrevioTotal) / d.netaPrevioTotal) * 100) : '—';

  const barras: Barra[] = d.series.map((s) => ({
    etiqueta: NOMBRE_MES[s.mes],
    valor: s.neta,
    valor2: s.presupuesto,
    titulo: `${NOMBRE_MES[s.mes]} ${d.anio}`,
  }));

  return (
    <div>
      <p className="breadcrumb">Cuadro mando comercial · Resumen</p>
      <h1>Resumen · {d.empresa.nombre}</h1>
      <p style={{ color: 'var(--muted)', maxWidth: 760 }}>
        Ejercicio {d.anio}. Los indicadores leen de Supabase con la RLS del rol conectado y de la
        empresa seleccionada en la cabecera.
      </p>

      {resumen && (
        <div className="card" style={{ borderLeft: '3px solid var(--accent)' }}>
          <h2 style={{ marginBottom: 4 }}>Tu resumen de hoy</h2>
          <p style={{ fontFamily: 'var(--serif, serif)', fontSize: 17, lineHeight: 1.55, margin: 0 }}>
            {resumen.texto}
          </p>
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>
            {resumen.fecha} · {resumen.fuente === 'ia' ? 'generado con IA' : 'plantilla determinista'}
          </span>
        </div>
      )}

      <ul className="grid-kpis">
        <Kpi etiqueta={`Facturación neta ${d.anio}`} valor={eur(d.neta)} nota={`vs ${d.anioPrevio}: ${delta}`} />
        <Kpi etiqueta="Cumplimiento presupuesto" valor={d.cumplimiento === null ? '—' : `${decimal(d.cumplimiento)} %`} nota={d.cumplimiento === null ? 'sin presupuesto' : `sobre presupuesto ${eur(d.presupuesto)}`} />
        <Kpi etiqueta="Unidades facturadas" valor={numero(d.unidades)} nota={`${d.nFacturas} facturas`} />
        <Kpi etiqueta="Ticket medio" valor={eur(d.ticketMedio)} nota="por factura" />
        <Kpi etiqueta="Precio medio de venta" valor={eur(d.precioMedio)} nota="por unidad" />
        <Kpi etiqueta="Presupuesto anual" valor={eur(d.presupuesto)} nota={`ejercicio ${d.anio}`} />
      </ul>

      {kpisExtra.length > 0 && (
        <>
          <h2 style={{ marginBottom: 0 }}>
            KPIs personalizados
            {kpisExtraTotal.length > MAX_KPI_PORTADA && (
              <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--muted)', marginLeft: 10 }}>
                mostrando {MAX_KPI_PORTADA} de {kpisExtraTotal.length} — gestionables en /kpis
              </span>
            )}
          </h2>
          <ul className="grid-kpis">
            {kpisExtra.map((k) => (
              <li key={k.id} className="kpi">
                <span className="kpi-etiqueta">{k.nombre}</span>
                <strong className="kpi-valor" style={{ color: k.estaBueno === null ? undefined : k.estaBueno ? 'var(--verde)' : 'var(--rojo)' }}>
                  {k.fmt}
                </strong>
                <span className="kpi-nota">
                  {k.objetivo != null
                    ? `${k.objetivo_op === 'gte' ? 'Objetivo ≥' : 'Objetivo ≤'} ${FORMATOS[k.formato]?.fmt(k.objetivo) ?? k.objetivo}`
                    : ' '}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="card">
        <h2>Evolución mensual de la facturación frente a presupuesto</h2>
        <GraficoBarras series={barras} formato={eur} leyenda={{ a: 'Facturación neta', b: 'Presupuesto' }} />
      </div>

      <div className="card">
        <h2>Top 5 clientes por facturación {d.anio}</h2>
        {d.topClientes.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>Sin clientes con facturación en el ejercicio.</p>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Cliente</th>
                <th className="td-num">Facturación neta</th>
              </tr>
            </thead>
            <tbody>
              {d.topClientes.map((c, i) => (
                <tr key={c.id}>
                  <td>{i + 1}. {c.nombre}</td>
                  <td className="td-num">{eur(c.neta)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Bloques del cuadro de mando</h2>
        <div className="chips">
          {bloquesVisibles.map((b) => (
            <Link key={b.slug} href={b.slug} className="chip bloque chip-enlace">
              {b.numero}. {b.titulo}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}