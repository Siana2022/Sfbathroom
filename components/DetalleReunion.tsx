'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import type { EventoAgenda } from '@/lib/datos/agenda';
import SelectorBuscable from '@/components/SelectorBuscable';

const TIPOS_SEGUIMIENTO: { valor: string; etiqueta: string }[] = [
  { valor: 'pedido_solicitado', etiqueta: 'Pedido solicitado' },
  { valor: 'reunion_seguimiento', etiqueta: 'Reunión de seguimiento' },
  { valor: 'otros', etiqueta: 'Otros' },
];

const TIPOS_REUNION: Record<string, string> = {
  presencial: 'Presencial',
  online: 'Online',
  telefonica: 'Telefónica',
  email: 'Email',
};

const ESTADOS: Record<string, string> = {
  programada: 'Programada',
  realizada: 'Realizada',
  ganada: 'Cerrada · ganada',
  perdida: 'Cerrada · perdida',
  cancelada: 'Cancelada',
};

const RESULTADOS: { valor: string; etiqueta: string }[] = [
  { valor: 'ganada', etiqueta: 'Cerrada / ganada' },
  { valor: 'pedido', etiqueta: 'Pedido solicitado' },
  { valor: 'seguimiento', etiqueta: 'Requiere seguimiento' },
  { valor: 'perdida', etiqueta: 'Cerrada / perdida' },
  { valor: 'cancelada', etiqueta: 'Cancelada / no asistió' },
];

export default function DetalleReunion({
  evento,
  empresaId,
  comercialId,
}: {
  evento: EventoAgenda;
  empresaId: string;
  comercialId: string | null;
}) {
  const supabase = createClient();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [clientes, setClientes] = useState<{ id: string; nombre: string; empresaId: string }[]>([]);
  const [clienteNuevo, setClienteNuevo] = useState('');

  const [nota, setNota] = useState('');
  const [tipoSeguimiento, setTipoSeguimiento] = useState('reunion_seguimiento');
  const [motivo, setMotivo] = useState('');

  const [editando, setEditando] = useState(false);
  const [edClienteId, setEdClienteId] = useState(evento.clienteId ?? (evento.clienteNombre ? '__potencial__' : ''));
  const [edNombrePotencial, setEdNombrePotencial] = useState(evento.clienteId ? '' : (evento.clienteNombre ?? ''));
  const [edAsunto, setEdAsunto] = useState(evento.asunto);
  const [edFecha, setEdFecha] = useState(evento.fecha);
  const [edHora, setEdHora] = useState(evento.hora ? evento.hora.slice(0, 5) : '');
  const [edTipo, setEdTipo] = useState(evento.tipo);
  const [edNotas, setEdNotas] = useState(evento.notas ?? '');
  const [fechaNueva, setFechaNueva] = useState(evento.fecha);
  const [plantillas, setPlantillas] = useState<{ id: string; nombre: string; puntos: string[] }[]>([]);
  const [horaNueva, setHoraNueva] = useState(evento.hora ? evento.hora.slice(0, 5) : '');

  const [subiendo, setSubiendo] = useState(false);
  const [finalizando, setFinalizando] = useState(false);
  const [resultado, setResultado] = useState('ganada');
  const [importe, setImporte] = useState(evento.importeEstimado !== null ? String(evento.importeEstimado) : '');
  const [pedidoRef, setPedidoRef] = useState(evento.pedidoRef ?? '');
  const [motivoCierre, setMotivoCierre] = useState(evento.motivoCierre ?? '');
  const [proxFecha, setProxFecha] = useState(evento.fecha);
  const [proxHora, setProxHora] = useState('');
  const [proxAsunto, setProxAsunto] = useState(`Seguimiento: ${evento.asunto}`);

  const finalizada = evento.estado !== 'programada';

  async function añadirNota() {
    if (!nota.trim()) return;
    setError(null);
    startTransition(async () => {
      const { error: e } = await supabase.from('agenda_notas').insert({
        agenda_id: evento.id,
        empresa_id: empresaId,
        comercial_id: comercialId,
        texto: nota.trim(),
        tipo: tipoSeguimiento,
        motivo: tipoSeguimiento === 'otros' ? motivo.trim() || null : null,
      });
      if (e) setError(e.message);
      else {
        setNota('');
        setMotivo('');
        setTipoSeguimiento('reunion_seguimiento');
        router.refresh();
      }
    });
  }

  useEffect(() => {
    const supabase = createClient();
    supabase
      .from('clientes')
      .select('id, nombre, empresa_id')
      .order('nombre')
      .limit(3000)
      .then(({ data }) => {
        const filas = (data ?? []) as unknown as { id: string; nombre: string; empresa_id: string }[];
        setClientes(filas.map((c) => ({ id: c.id, nombre: c.nombre, empresaId: c.empresa_id })));
      });
  }, []);

  useEffect(() => {
    let cancelado = false;
    supabase
      .from('reunion_plantillas')
      .select('id, nombre, puntos')
      .order('nombre')
      .then(({ data }) => {
        if (!cancelado) setPlantillas((data ?? []) as { id: string; nombre: string; puntos: string[] }[]);
      });
    return () => {
      cancelado = true;
    };
  }, []);

  async function reagendar() {
    if (!fechaNueva) return;
    const antes = `${evento.fecha}${evento.hora ? ` ${evento.hora.slice(0, 5)}` : ''}`;
    const despues = `${fechaNueva}${horaNueva ? ` ${horaNueva}` : ''}`;
    const { error: e } = await supabase
      .from('agenda')
      .update({ fecha: fechaNueva, hora: horaNueva || null })
      .eq('id', evento.id);
    if (e) {
      setError(e.message);
      return;
    }
    await supabase.from('agenda_notas').insert({
      agenda_id: evento.id,
      empresa_id: empresaId,
      comercial_id: comercialId,
      texto: `Reagendada: ${antes} → ${despues}`,
      tipo: 'sistema',
    });
    await supabase.from('agenda_cambios').insert({
      agenda_id: evento.id,
      fecha_anterior: evento.fecha,
      hora_anterior: evento.hora,
      fecha_nueva: fechaNueva,
      hora_nueva: horaNueva || null,
    });
    router.refresh();
  }

  async function guardarEdicion() {
    if (!edAsunto.trim() || !edFecha) {
      setError('El asunto y la fecha son obligatorios.');
      return;
    }
    const esPotencial = edClienteId === '__potencial__';
    if (!esPotencial && !edClienteId) {
      setError('Elige un cliente o CLIENTE POTENCIAL.');
      return;
    }
    if (esPotencial && !edNombrePotencial.trim()) {
      setError('Escribe el nombre del cliente potencial.');
      return;
    }
    setError(null);
    const cambioCliente = edClienteId !== (evento.clienteId ?? (evento.clienteNombre ? '__potencial__' : ''));
    const clienteElegido = clientes.find((c) => c.id === edClienteId);
    startTransition(async () => {
      const { error: e } = await supabase
        .from('agenda')
        .update({
          asunto: edAsunto.trim(),
          fecha: edFecha,
          hora: edHora || null,
          tipo: edTipo,
          notas: edNotas.trim() || null,
          cliente_id: esPotencial ? null : edClienteId,
          cliente_potencial: esPotencial ? edNombrePotencial.trim() : null,
          // Si cambia el cliente, la empresa y el contacto del anterior ya no valen.
          ...(cambioCliente
            ? {
                empresa_id: esPotencial ? null : (clienteElegido?.empresaId ?? evento.empresaId),
                contacto_id: null,
                contacto_nombre: null,
                contacto_telefono: null,
                contacto_email: null,
              }
            : {}),
        })
        .eq('id', evento.id);
      if (e) {
        setError(e.message);
        return;
      }
      if (edFecha !== evento.fecha || (edHora || null) !== (evento.hora ? evento.hora.slice(0, 5) : null)) {
        await supabase.from('agenda_cambios').insert({
          agenda_id: evento.id,
          fecha_anterior: evento.fecha,
          hora_anterior: evento.hora,
          fecha_nueva: edFecha,
          hora_nueva: edHora || null,
          motivo: 'Edición de la reunión',
        });
      }
      setEditando(false);
      router.refresh();
    });
  }

  async function finalizar() {
    setError(null);
    let estado = 'realizada';
    let texto = 'Reunión finalizada.';
    let nuevaReunionId: string | null = null;

    if (resultado === 'ganada' || resultado === 'pedido') {
      estado = 'ganada';
      texto =
        resultado === 'pedido'
          ? `Resultado: pedido solicitado${importe ? ` · ${importe} €` : ''}${pedidoRef ? ` · pedido ${pedidoRef}` : ''}`
          : `Resultado: cerrada/ganada${importe ? ` · ${importe} €` : ''}${pedidoRef ? ` · pedido ${pedidoRef}` : ''}`;
    } else if (resultado === 'perdida') {
      estado = 'perdida';
      texto = `Resultado: cerrada/perdida${motivoCierre ? ` · ${motivoCierre}` : ''}`;
    } else if (resultado === 'cancelada') {
      estado = 'cancelada';
      texto = 'Reunión cancelada / no asistió.';
    } else if (resultado === 'seguimiento') {
      estado = 'realizada';
      if (!proxFecha) {
        setError('Indica la fecha de la próxima reunión.');
        return;
      }
      const { data: creada, error: eCrear } = await supabase
        .from('agenda')
        .insert({
          empresa_id: evento.empresaId ?? empresaId,
          comercial_id: comercialId,
          cliente_id: evento.clienteId,
          cliente_potencial: evento.clienteId ? null : evento.clienteNombre,
          fecha: proxFecha,
          hora: proxHora || null,
          asunto: proxAsunto.trim() || `Seguimiento: ${evento.asunto}`,
          tipo: evento.tipo,
          estado: 'programada',
        })
        .select('id')
        .single();
      if (eCrear) {
        setError(eCrear.message);
        return;
      }
      nuevaReunionId = (creada as { id: string }).id;
      texto = `Requiere seguimiento · próxima reunión ${proxFecha}${proxHora ? ` ${proxHora}` : ''}`;
    }

    let pedidoId: string | null = null;
    if (pedidoRef.trim()) {
      const { data: ped } = await supabase
        .from('pedidos')
        .select('id')
        .eq('empresa_id', empresaId)
        .eq('numero_erp', pedidoRef.trim())
        .maybeSingle();
      pedidoId = (ped as { id: string } | null)?.id ?? null;
    }

    const { error: e } = await supabase
      .from('agenda')
      .update({
        estado,
        completada: true,
        importe_estimado: resultado === 'ganada' || resultado === 'pedido' ? Number(importe) || null : null,
        pedido_ref: pedidoRef.trim() || null,
        pedido_id: pedidoId,
        motivo_cierre: resultado === 'perdida' ? motivoCierre.trim() || null : null,
        proxima_reunion_id: nuevaReunionId,
      })
      .eq('id', evento.id);
    if (e) {
      setError(e.message);
      return;
    }
    await supabase.from('agenda_notas').insert({
      agenda_id: evento.id,
      empresa_id: empresaId,
      comercial_id: comercialId,
      texto,
      tipo: 'sistema',
    });
    setFinalizando(false);
    router.refresh();
  }

  async function reabrir() {
    const { error: e } = await supabase
      .from('agenda')
      .update({ estado: 'programada', completada: false, proxima_reunion_id: null })
      .eq('id', evento.id);
    if (e) {
      setError(e.message);
      return;
    }
    await supabase.from('agenda_notas').insert({
      agenda_id: evento.id,
      empresa_id: empresaId,
      comercial_id: comercialId,
      texto: 'Reunión reabierta.',
      tipo: 'sistema',
    });
    router.refresh();
  }

  async function subirArchivo(file: File) {
    setError(null);
    setSubiendo(true);
    const limpio = file.name.replace(/[^\w.\-]+/g, '_');
    const ruta = `${evento.id}/${Date.now()}-${limpio}`;
    const { error: e } = await supabase.storage.from('agenda-adjuntos').upload(ruta, file, { upsert: false });
    setSubiendo(false);
    if (e) {
      setError(e.message);
      return;
    }
    router.refresh();
  }

  async function borrarArchivo(nombre: string) {
    if (!window.confirm('¿Eliminar este adjunto?')) return;
    const { error: e } = await supabase.storage.from('agenda-adjuntos').remove([`${evento.id}/${nombre}`]);
    if (e) setError(e.message);
    else router.refresh();
  }

  async function borrar() {
    if (!window.confirm('¿Borrar esta reunión y todo su seguimiento? No se puede deshacer.')) return;
    startTransition(async () => {
      const { error: e } = await supabase.from('agenda').delete().eq('id', evento.id);
      if (e) setError(e.message);
      else router.push('/agenda');
    });
  }

  return (
    <div>
      <div className="card">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
          <div>
            <div style={{ color: 'var(--muted)', fontSize: 12 }}>Fecha</div>
            <strong>{evento.fecha}</strong>
          </div>
          <div>
            <div style={{ color: 'var(--muted)', fontSize: 12 }}>Hora</div>
            <strong>{evento.hora ? evento.hora.slice(0, 5) : '—'}</strong>
          </div>
          <div>
            <div style={{ color: 'var(--muted)', fontSize: 12 }}>Cliente</div>
            <strong>{evento.clienteNombre ?? '—'}</strong>
            {!evento.clienteId ? (
              <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                  {evento.clienteNombre ? 'Cliente potencial · asígnalo cuando exista' : 'Sin cliente'}
                </span>
                <SelectorBuscable
                  etiqueta=""
                  opciones={clientes.map((c) => ({ id: c.id, nombre: c.nombre }))}
                  valor={clienteNuevo}
                  onChange={(id) => setClienteNuevo(id ?? '')}
                  textoTodos="—"
                  placeholder="Buscar el cliente creado…"
                />
                <button
                  type="button"
                  className="boton"
                  disabled={!clienteNuevo || pending}
                  onClick={() => {
                    if (!clienteNuevo) return;
                    startTransition(async () => {
                      const supabase = createClient();
                      const { error: e } = await supabase
                        .from('agenda')
                        .update({ cliente_id: clienteNuevo, cliente_potencial: null })
                        .eq('id', evento.id);
                      if (e) setError(e.message);
                      else router.refresh();
                    });
                  }}
                >
                  Asignar cliente
                </button>
              </div>
            ) : null}
            {evento.contacto?.nombre ? (
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Contacto: {evento.contacto.nombre}
                {evento.contacto.telefono ? ` · ${evento.contacto.telefono}` : ''}
                {evento.contacto.email ? ` · ${evento.contacto.email}` : ''}
              </div>
            ) : evento.clienteContacto ? (
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {evento.clienteContacto.persona ?? ''}
                {evento.clienteContacto.telefono ? ` · ${evento.clienteContacto.telefono}` : ''}
                {evento.clienteContacto.email ? ` · ${evento.clienteContacto.email}` : ''}
              </div>
            ) : null}
          </div>
          <div>
            <div style={{ color: 'var(--muted)', fontSize: 12 }}>Tipo</div>
            <strong>{TIPOS_REUNION[evento.tipo] ?? evento.tipo}</strong>
          </div>
          <div>
            <div style={{ color: 'var(--muted)', fontSize: 12 }}>Estado</div>
            <strong>{ESTADOS[evento.estado] ?? evento.estado}</strong>
          </div>
          {evento.importeEstimado !== null ? (
            <div>
              <div style={{ color: 'var(--muted)', fontSize: 12 }}>Importe</div>
              <strong>{evento.importeEstimado} €</strong>
            </div>
          ) : null}
          {evento.pedidoRef ? (
            <div>
              <div style={{ color: 'var(--muted)', fontSize: 12 }}>Pedido</div>
              <strong>{evento.pedidoRef}</strong>
              {evento.pedido ? (
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  vinculado · {evento.pedido.importe.toFixed(2)} €
                  {evento.importeEstimado !== null && Math.abs(evento.pedido.importe - evento.importeEstimado) > 0.01
                    ? ' (no coincide con el importe estimado)'
                    : ''}
                </div>
              ) : (
                <div style={{ fontSize: 12, color: 'var(--rojo)' }}>no encontrado en pedidos</div>
              )}
            </div>
          ) : null}
        </div>

        {evento.notas ? (
          <div style={{ marginTop: 14 }}>
            <div style={{ color: 'var(--muted)', fontSize: 12, marginBottom: 4 }}>Notas iniciales</div>
            <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{evento.notas}</p>
          </div>
        ) : null}

        {evento.motivoCierre ? (
          <div style={{ marginTop: 14 }}>
            <div style={{ color: 'var(--muted)', fontSize: 12, marginBottom: 4 }}>Motivo de cierre</div>
            <p style={{ margin: 0 }}>{evento.motivoCierre}</p>
          </div>
        ) : null}

        <div style={{ marginTop: 14 }}>
          <button type="button" className="boton" onClick={() => setEditando((v) => !v)} disabled={pending}>
            {editando ? 'Cancelar edición' : 'Editar datos'}
          </button>
        </div>

        {editando ? (
          <div style={{ marginTop: 12, padding: 14, background: 'var(--wash)', borderRadius: 10 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label className="campo-filtro">
                Fecha *
                <input type="date" value={edFecha} onChange={(e) => setEdFecha(e.target.value)} />
              </label>
              <label className="campo-filtro">
                Hora
                <input type="time" value={edHora} onChange={(e) => setEdHora(e.target.value)} />
              </label>
              <label className="campo-filtro">
                Tipo
                <select value={edTipo} onChange={(e) => setEdTipo(e.target.value)}>
                  {Object.entries(TIPOS_REUNION).map(([valor, etiqueta]) => (
                    <option key={valor} value={valor}>{etiqueta}</option>
                  ))}
                </select>
              </label>
              <label className="campo-filtro" style={{ flex: 1, minWidth: 260 }}>
                Asunto *
                <input type="text" value={edAsunto} onChange={(e) => setEdAsunto(e.target.value)} />
              </label>
            </div>
            <div style={{ marginTop: 10, maxWidth: 420 }}>
              <SelectorBuscable
                etiqueta="Cliente"
                opciones={[
                  { id: '__potencial__', nombre: 'CLIENTE POTENCIAL' },
                  ...clientes.map((c) => ({ id: c.id, nombre: c.nombre })),
                ]}
                valor={edClienteId}
                onChange={(id) => setEdClienteId(id ?? '')}
                textoTodos="—"
                placeholder="Buscar cliente…"
              />
            </div>
            {edClienteId === '__potencial__' ? (
              <label className="campo-filtro" style={{ display: 'block', marginTop: 8, maxWidth: 420 }}>
                Nombre del cliente potencial *
                <input
                  type="text"
                  value={edNombrePotencial}
                  onChange={(e) => setEdNombrePotencial(e.target.value)}
                  style={{ width: '100%', marginTop: 4 }}
                />
              </label>
            ) : null}
            <label className="campo-filtro" style={{ display: 'block', marginTop: 10 }}>
              Notas
              <textarea
                value={edNotas}
                onChange={(e) => setEdNotas(e.target.value)}
                rows={3}
                style={{ width: '100%', marginTop: 4 }}
              />
            </label>
            <button type="button" className="boton boton-primario" onClick={guardarEdicion} disabled={pending} style={{ marginTop: 10 }}>
              Guardar cambios
            </button>
          </div>
        ) : null}

        {!finalizada ? (
          <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border-2)' }}>
            <div style={{ color: 'var(--muted)', fontSize: 12, marginBottom: 6 }}>Reagendar</div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label className="campo-filtro">
                Nueva fecha
                <input type="date" value={fechaNueva} onChange={(e) => setFechaNueva(e.target.value)} />
              </label>
              <label className="campo-filtro">
                Nueva hora
                <input type="time" value={horaNueva} onChange={(e) => setHoraNueva(e.target.value)} />
              </label>
              <button type="button" className="boton" onClick={reagendar} disabled={pending || !fechaNueva}>
                Reagendar
              </button>
              <button type="button" className="boton" onClick={() => setFinalizando((v) => !v)}>
                {finalizando ? 'Cancelar cierre' : 'Finalizar reunión'}
              </button>
            </div>
          </div>
        ) : null}

        {finalizando && !finalizada ? (
          <div style={{ marginTop: 14, padding: 14, background: 'var(--wash)', borderRadius: 10 }}>
            <h3 style={{ margin: '0 0 8px' }}>Resultado de la reunión</h3>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label className="campo-filtro">
                Resultado
                <select value={resultado} onChange={(e) => setResultado(e.target.value)}>
                  {RESULTADOS.map((r) => (
                    <option key={r.valor} value={r.valor}>{r.etiqueta}</option>
                  ))}
                </select>
              </label>
              {(resultado === 'ganada' || resultado === 'pedido') ? (
                <>
                  <label className="campo-filtro">
                    Importe (€)
                    <input type="number" min={0} step={0.01} value={importe} onChange={(e) => setImporte(e.target.value)} />
                  </label>
                  <label className="campo-filtro">
                    Nº pedido
                    <input type="text" value={pedidoRef} onChange={(e) => setPedidoRef(e.target.value)} />
                  </label>
                </>
              ) : null}
              {resultado === 'perdida' ? (
                <label className="campo-filtro" style={{ flex: 1, minWidth: 220 }}>
                  Motivo
                  <input type="text" value={motivoCierre} onChange={(e) => setMotivoCierre(e.target.value)} placeholder="Precio, competencia, timing…" />
                </label>
              ) : null}
              {resultado === 'seguimiento' ? (
                <>
                  <label className="campo-filtro">
                    Próxima fecha *
                    <input type="date" value={proxFecha} onChange={(e) => setProxFecha(e.target.value)} />
                  </label>
                  <label className="campo-filtro">
                    Hora
                    <input type="time" value={proxHora} onChange={(e) => setProxHora(e.target.value)} />
                  </label>
                  <label className="campo-filtro" style={{ flex: 1, minWidth: 220 }}>
                    Asunto
                    <input type="text" value={proxAsunto} onChange={(e) => setProxAsunto(e.target.value)} />
                  </label>
                </>
              ) : null}
            </div>
            {error ? <p className="nota" style={{ color: 'var(--rojo)' }}>{error}</p> : null}
            <div style={{ marginTop: 10 }}>
              <button type="button" className="boton" onClick={finalizar} disabled={pending}>
                Guardar resultado
              </button>
            </div>
          </div>
        ) : null}

        {finalizada ? (
          <div style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="boton" onClick={reabrir} disabled={pending}>Reabrir reunión</button>
            <button type="button" className="boton" onClick={borrar} disabled={pending}>Borrar reunión</button>
          </div>
        ) : null}
      </div>

      <div className="card">
        <h2>Adjuntos y actas</h2>
        {evento.adjuntos.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>Sin adjuntos.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {evento.adjuntos.map((a) => (
              <li key={a.nombre} style={{ marginBottom: 6 }}>
                {a.url ? (
                  <a href={a.url} target="_blank" rel="noreferrer" className="enlace">{a.nombre}</a>
                ) : (
                  a.nombre
                )}{' '}
                <button type="button" className="boton" onClick={() => borrarArchivo(a.nombre)} disabled={pending}>
                  Eliminar
                </button>
              </li>
            ))}
          </ul>
        )}
        <div style={{ marginTop: 10 }}>
          <label className="boton" style={{ cursor: 'pointer', display: 'inline-block' }}>
            {subiendo ? 'Subiendo…' : 'Subir archivo'}
            <input
              type="file"
              style={{ display: 'none' }}
              disabled={subiendo}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) subirArchivo(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      <div className="card">
        <h2>Seguimiento completo</h2>
        {evento.seguimiento.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>Sin seguimiento todavía.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {evento.seguimiento.map((n) => (
              <li key={n.id} style={{ marginBottom: 12 }}>
                <span style={{ color: 'var(--muted)', fontSize: 12 }}>
                  {n.fecha.slice(0, 16).replace('T', ' ')} ·{' '}
                  {n.tipo === 'sistema'
                    ? 'Sistema'
                    : (TIPOS_SEGUIMIENTO.find((tp) => tp.valor === n.tipo)?.etiqueta ?? n.tipo)}
                  {n.tipo === 'otros' && n.motivo ? `: ${n.motivo}` : ''}
                </span>
                <div style={{ whiteSpace: 'pre-wrap' }}>{n.texto}</div>
              </li>
            ))}
          </ul>
        )}

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
          <label className="campo-filtro">
            Tipo de seguimiento
            <select value={tipoSeguimiento} onChange={(e) => setTipoSeguimiento(e.target.value)}>
              {TIPOS_SEGUIMIENTO.map((tp) => (
                <option key={tp.valor} value={tp.valor}>{tp.etiqueta}</option>
              ))}
            </select>
          </label>
          {tipoSeguimiento === 'otros' ? (
            <label className="campo-filtro" style={{ flex: 1, minWidth: 220 }}>
              Motivo
              <input type="text" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo de la reunión" />
            </label>
          ) : null}
        </div>

        {plantillas.length > 0 ? (
          <label className="campo-filtro" style={{ marginTop: 10, display: 'block' }}>
            Insertar plantilla
            <select
              value=""
              onChange={(e) => {
                const p = plantillas.find((x) => x.id === e.target.value);
                if (!p) return;
                setNota((prev) => `${prev ? `${prev}\n` : ''}${p.nombre}:\n- ${(p.puntos ?? []).join('\n- ')}`);
              }}
            >
              <option value="">— Elegir —</option>
              {plantillas.map((p) => (
                <option key={p.id} value={p.id}>{p.nombre}</option>
              ))}
            </select>
          </label>
        ) : null}
        <textarea
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          placeholder="Añadir nota de seguimiento"
          rows={3}
          style={{ width: '100%', marginTop: 10, padding: 10, border: '1px solid var(--border-2)', borderRadius: 8 }}
        />
        {error ? <p className="nota" style={{ color: 'var(--rojo)' }}>{error}</p> : null}
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button type="button" className="boton" onClick={añadirNota} disabled={pending || !nota.trim()}>
            Guardar nota
          </button>
          {!finalizada ? (
            <button type="button" className="boton" onClick={borrar} disabled={pending}>
              Borrar reunión
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
