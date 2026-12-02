'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import SelectorBuscable from '@/components/SelectorBuscable';
import type { Reclamacion, OpcionSel, OpcionArticulo } from '@/lib/datos/reclamaciones';

type Props = {
  empresaId: string;
  reclamaciones: Reclamacion[];
  clientes: OpcionSel[];
  articulos: OpcionArticulo[];
  puedeBorrar: boolean;
};

type Form = {
  num_reclamacion: string;
  fecha: string;
  cliente_id: string;
  cliente_nombre: string;
  num_reclamacion_cliente: string;
  situacion: string;
  articulo_id: string;
  codigo: string;
  producto: string;
  motivo: string;
  cantidad: string;
  decision: string;
  reposicion_abono: string;
};

const FORM_VACIO: Form = {
  num_reclamacion: '',
  fecha: new Date().toISOString().slice(0, 10),
  cliente_id: '',
  cliente_nombre: '',
  num_reclamacion_cliente: '',
  situacion: '',
  articulo_id: '',
  codigo: '',
  producto: '',
  motivo: '',
  cantidad: '',
  decision: '',
  reposicion_abono: '',
};

function sanearNombre(nombre: string): string {
  return nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9.\-_]/g, '_');
}

const estiloInput: React.CSSProperties = {
  padding: '6px 8px',
  borderRadius: 6,
  border: '1px solid var(--borde, #333)',
  background: 'var(--card-bg)',
  color: 'inherit',
  width: '100%',
};

export default function ReclamacionesPanel({ empresaId, reclamaciones, clientes, articulos, puedeBorrar }: Props) {
  const router = useRouter();
  const supabase = createClient();

  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(FORM_VACIO);
  const [foto, setFoto] = useState<File | null>(null);
  const [fotoPathActual, setFotoPathActual] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<{ ok?: boolean; texto: string } | null>(null);

  const opcionesArticulo = useMemo(
    () => articulos.map((a) => ({ id: a.id, nombre: a.codigo ? `${a.codigo} · ${a.nombre}` : a.nombre })),
    [articulos],
  );

  const filtradas = useMemo(() => {
    const t = q.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    if (!t) return reclamaciones;
    return reclamaciones.filter((r) =>
      [r.num_reclamacion, r.cliente_label, r.num_reclamacion_cliente, r.situacion, r.codigo, r.producto, r.motivo, r.decision]
        .filter(Boolean)
        .some((v) => String(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(t)),
    );
  }, [reclamaciones, q]);

  function set<K extends keyof Form>(clave: K, valor: Form[K]) {
    setForm((prev) => ({ ...prev, [clave]: valor }));
  }

  async function abrirNueva() {
    setEditId(null);
    setFoto(null);
    setFotoPathActual(null);
    setMensaje(null);
    let sugerido = '';
    const { data } = await supabase.rpc('siguiente_num_reclamacion', { p_empresa: empresaId });
    if (typeof data === 'string') sugerido = data;
    setForm({ ...FORM_VACIO, num_reclamacion: sugerido, fecha: new Date().toISOString().slice(0, 10) });
    setAbierto(true);
  }

  function abrirEditar(r: Reclamacion) {
    setEditId(r.id);
    setFoto(null);
    setFotoPathActual(r.foto_path ?? null);
    setMensaje(null);
    setForm({
      num_reclamacion: r.num_reclamacion ?? '',
      fecha: r.fecha ?? '',
      cliente_id: r.cliente_id ?? '',
      cliente_nombre: r.cliente_nombre ?? r.cliente_label ?? '',
      num_reclamacion_cliente: r.num_reclamacion_cliente ?? '',
      situacion: r.situacion ?? '',
      articulo_id: r.articulo_id ?? '',
      codigo: r.codigo ?? '',
      producto: r.producto ?? '',
      motivo: r.motivo ?? '',
      cantidad: r.cantidad != null ? String(r.cantidad) : '',
      decision: r.decision ?? '',
      reposicion_abono: r.reposicion_abono ?? '',
    });
    setAbierto(true);
  }

  function cerrar() {
    setAbierto(false);
    setEditId(null);
    setFoto(null);
  }

  function elegirCliente(id: string | undefined) {
    const c = clientes.find((x) => x.id === id);
    setForm((prev) => ({ ...prev, cliente_id: id ?? '', cliente_nombre: c?.nombre ?? '' }));
  }

  function elegirArticulo(id: string | undefined) {
    const a = articulos.find((x) => x.id === id);
    setForm((prev) => ({
      ...prev,
      articulo_id: id ?? '',
      codigo: a?.codigo ?? prev.codigo,
      producto: a?.nombre ?? prev.producto,
    }));
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    setMensaje(null);

    let fotoPath = fotoPathActual;
    if (foto) {
      const ruta = `${empresaId}/${Date.now()}-${sanearNombre(foto.name)}`;
      const { error: errSubida } = await supabase.storage.from('reclamaciones').upload(ruta, foto, { upsert: false });
      if (errSubida) {
        setMensaje({ texto: `No se pudo subir la foto: ${errSubida.message}` });
        setGuardando(false);
        return;
      }
      fotoPath = ruta;
    }

    const payload = {
      empresa_id: empresaId,
      num_reclamacion: form.num_reclamacion.trim() || null,
      cliente_id: form.cliente_id || null,
      cliente_nombre: form.cliente_nombre.trim() || null,
      num_reclamacion_cliente: form.num_reclamacion_cliente.trim() || null,
      situacion: form.situacion.trim() || null,
      articulo_id: form.articulo_id || null,
      codigo: form.codigo.trim() || null,
      producto: form.producto.trim() || null,
      motivo: form.motivo.trim() || null,
      cantidad: form.cantidad === '' ? null : Number(form.cantidad),
      decision: form.decision.trim() || null,
      reposicion_abono: form.reposicion_abono.trim() || null,
      fecha: form.fecha || null,
      foto_path: fotoPath,
    };

    const resp = editId
      ? await supabase.from('reclamaciones').update(payload).eq('id', editId)
      : await supabase.from('reclamaciones').insert(payload);

    if (resp.error) {
      setMensaje({ texto: `Error al guardar: ${resp.error.message}` });
      setGuardando(false);
      return;
    }
    setMensaje({ ok: true, texto: editId ? 'Reclamación actualizada.' : 'Reclamación creada.' });
    setGuardando(false);
    cerrar();
    router.refresh();
  }

  async function borrar(r: Reclamacion) {
    if (!window.confirm(`¿Borrar la reclamación ${r.num_reclamacion ?? ''}? No se puede deshacer.`)) return;
    const { error } = await supabase.from('reclamaciones').delete().eq('id', r.id);
    if (error) {
      setMensaje({ texto: `Error al borrar: ${error.message}` });
      return;
    }
    router.refresh();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {mensaje ? (
        <p className="nota" style={mensaje.ok ? undefined : { color: 'var(--error, darkred)' }}>
          {mensaje.texto}
        </p>
      ) : null}

      {abierto && (
        <div className="card">
          <h2>{editId ? 'Editar reclamación' : 'Nueva reclamación'}</h2>
          <form onSubmit={guardar} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem' }}>
              <span>Nº reclamación</span>
              <input style={estiloInput} value={form.num_reclamacion} onChange={(e) => set('num_reclamacion', e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem' }}>
              <span>Fecha</span>
              <input type="date" style={estiloInput} value={form.fecha} onChange={(e) => set('fecha', e.target.value)} />
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem' }}>
              <SelectorBuscable
                opciones={clientes}
                valor={form.cliente_id}
                onChange={elegirCliente}
                etiqueta="Cliente"
                textoTodos="— sin cliente —"
                placeholder="Buscar cliente…"
              />
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem' }}>
              <span>Nº reclamación cliente</span>
              <input style={estiloInput} value={form.num_reclamacion_cliente} onChange={(e) => set('num_reclamacion_cliente', e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem' }}>
              <span>Situación</span>
              <input style={estiloInput} value={form.situacion} onChange={(e) => set('situacion', e.target.value)} />
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem' }}>
              <SelectorBuscable
                opciones={opcionesArticulo}
                valor={form.articulo_id}
                onChange={elegirArticulo}
                etiqueta="Artículo (autorrellena código y producto)"
                textoTodos="— ninguno —"
                placeholder="Buscar artículo…"
              />
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem' }}>
              <span>Código (referencia)</span>
              <input style={estiloInput} value={form.codigo} onChange={(e) => set('codigo', e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem' }}>
              <span>Producto</span>
              <input style={estiloInput} value={form.producto} onChange={(e) => set('producto', e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem' }}>
              <span>Cantidad</span>
              <input type="number" step="any" style={estiloInput} value={form.cantidad} onChange={(e) => set('cantidad', e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem' }}>
              <span>Decisión</span>
              <input style={estiloInput} value={form.decision} onChange={(e) => set('decision', e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem' }}>
              <span>Reposición / ABONO en Fra. Nº</span>
              <input style={estiloInput} value={form.reposicion_abono} onChange={(e) => set('reposicion_abono', e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem', gridColumn: '1 / -1' }}>
              <span>Motivo</span>
              <textarea style={{ ...estiloInput, minHeight: 60, resize: 'vertical' }} value={form.motivo} onChange={(e) => set('motivo', e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem', gridColumn: '1 / -1' }}>
              <span>Foto {fotoPathActual ? '(ya hay una; elige otra para reemplazarla)' : ''}</span>
              <input type="file" accept="image/*" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
            </label>
            <div style={{ display: 'flex', gap: 8, gridColumn: '1 / -1' }}>
              <button className="boton" type="submit" disabled={guardando}>
                {guardando ? 'Guardando…' : editId ? 'Guardar cambios' : 'Crear reclamación'}
              </button>
              <button className="boton" type="button" onClick={cerrar} style={{ backgroundColor: 'transparent' }}>
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0 }}>Reclamaciones ({filtradas.length})</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              style={{ ...estiloInput, width: 220 }}
              placeholder="Buscar…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <button className="boton" onClick={abrirNueva} type="button">+ Nueva reclamación</button>
          </div>
        </div>
        <div style={{ maxHeight: 560, overflowX: 'auto' }}>
          <table className="tabla">
            <thead>
              <tr>
                <th>Nº</th>
                <th>Fecha</th>
                <th>Cliente</th>
                <th>Situación</th>
                <th>Código</th>
                <th>Producto</th>
                <th>Motivo</th>
                <th className="td-num">Cant.</th>
                <th>Decisión</th>
                <th>Rep./Abono</th>
                <th>Foto</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtradas.length === 0 ? (
                <tr>
                  <td colSpan={12} className="td-num">Sin reclamaciones.</td>
                </tr>
              ) : (
                filtradas.map((r) => (
                  <tr key={r.id}>
                    <td>{r.num_reclamacion ?? ''}</td>
                    <td>{r.fecha ?? ''}</td>
                    <td>{r.cliente_label ?? ''}</td>
                    <td>{r.situacion ?? ''}</td>
                    <td>{r.codigo ?? ''}</td>
                    <td>{r.producto ?? ''}</td>
                    <td style={{ maxWidth: 220, whiteSpace: 'normal' }}>{r.motivo ?? ''}</td>
                    <td className="td-num">{r.cantidad != null ? r.cantidad.toLocaleString('es-ES') : ''}</td>
                    <td>{r.decision ?? ''}</td>
                    <td>{r.reposicion_abono ?? ''}</td>
                    <td>
                      {r.foto_url ? (
                        <a href={r.foto_url} target="_blank" rel="noopener noreferrer">Ver</a>
                      ) : (
                        ''
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="boton" type="button" onClick={() => abrirEditar(r)} style={{ backgroundColor: 'transparent', padding: '2px 8px', marginRight: 4 }}>
                        Editar
                      </button>
                      {puedeBorrar && (
                        <button className="boton" type="button" onClick={() => void borrar(r)} style={{ backgroundColor: 'transparent', padding: '2px 8px', color: 'var(--error, darkred)' }}>
                          Borrar
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
