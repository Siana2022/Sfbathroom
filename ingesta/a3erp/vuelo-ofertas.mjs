/**
 * Carga de OFERTAS (presupuestos) de A3ERP: cabecera CABEOFEV y líneas LINEOFER.
 *
 * - Resuelve cliente y comercial por código dentro de la empresa.
 * - Upsert por (empresa_id, id_erp) y reemplaza las líneas de cada oferta.
 *
 * Uso (PC de la ingesta, con su .env):
 *   node --env-file=.env vuelo-ofertas.mjs
 *   node --env-file=.env vuelo-ofertas.mjs --empresa SF
 *   node --env-file=.env vuelo-ofertas.mjs --dias 30
 *   node --env-file=.env vuelo-ofertas.mjs --desde 2026-01-01
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import mssql from 'mssql';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '.');
const a3 = JSON.parse(readFileSync(resolve(raiz, 'config/a3erp.config.json'), 'utf8'));

const entorno = Object.fromEntries(
  ['MSSQL_HOST', 'MSSQL_PORT', 'MSSQL_USER', 'MSSQL_PASSWORD', 'MSSQL_ENCRYPT', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']
    .map((n) => [n, process.env[n] ?? '']),
);

if (!entorno.MSSQL_HOST || !entorno.SUPABASE_URL || !entorno.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Faltan variables: ejecuta con el .env de la ingesta.');
  process.exit(1);
}

const SUPABASE = entorno.SUPABASE_URL.replace(/\/$/, '');
const CABECERAS = {
  apikey: entorno.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${entorno.SUPABASE_SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
};
const conn = {
  server: entorno.MSSQL_HOST,
  port: Number(entorno.MSSQL_PORT || '1433'),
  user: entorno.MSSQL_USER,
  password: entorno.MSSQL_PASSWORD,
  options: { encrypt: entorno.MSSQL_ENCRYPT === 'true', trustServerCertificate: true },
};

function arg(nombre) {
  const i = process.argv.indexOf(nombre);
  return i === -1 ? undefined : process.argv[i + 1];
}

const soloEmpresa = arg('--empresa');
const desde = arg('--desde') ?? (arg('--dias') ? new Date(Date.now() - Number(arg('--dias')) * 86400000).toISOString().slice(0, 10) : undefined);
const LOTE = 400;

const norm = (v) => String(v ?? '').trim();
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const iso = (v) => (v ? new Date(v).toISOString().slice(0, 10) : null);

async function getJson(ruta) {
  const r = await fetch(`${SUPABASE}/rest/v1/${ruta}`, { headers: CABECERAS });
  if (!r.ok) throw new Error(`${ruta}: ${r.status} ${await r.text()}`);
  return r.json();
}

async function upsert(tabla, filas, conflicto) {
  if (filas.length === 0) return [];
  const r = await fetch(`${SUPABASE}/rest/v1/${tabla}?on_conflict=${conflicto}`, {
    method: 'POST',
    headers: { ...CABECERAS, Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify(filas),
  });
  if (!r.ok) throw new Error(`${tabla}: ${r.status} ${await r.text()}`);
  return r.json();
}

/** Reemplaza las líneas de un grupo de ofertas en pocas llamadas (no una por oferta). */
async function reemplazarLineas(ofertaIds, filas) {
  const LOTE_BORRADO = 100;
  for (let i = 0; i < ofertaIds.length; i += LOTE_BORRADO) {
    const trozo = ofertaIds.slice(i, i + LOTE_BORRADO).join(',');
    const del = await fetch(`${SUPABASE}/rest/v1/oferta_lineas?oferta_id=in.(${trozo})`, {
      method: 'DELETE',
      headers: CABECERAS,
    });
    if (!del.ok) throw new Error(`borrar lineas: ${del.status} ${await del.text()}`);
  }

  const LOTE_INSERCION = 500;
  for (let i = 0; i < filas.length; i += LOTE_INSERCION) {
    const ins = await fetch(`${SUPABASE}/rest/v1/oferta_lineas`, {
      method: 'POST',
      headers: CABECERAS,
      body: JSON.stringify(filas.slice(i, i + LOTE_INSERCION)),
    });
    if (!ins.ok) throw new Error(`insertar lineas: ${ins.status} ${await ins.text()}`);
  }
}

const pool = await mssql.connect(conn);

try {
  const empresas = (await getJson('empresas?select=id,codigo')).filter(
    (e) => !soloEmpresa || e.codigo.toUpperCase() === soloEmpresa.toUpperCase(),
  );

  for (const emp of empresas) {
    const cfg = a3.empresas.find((e) => e.codigo.toUpperCase() === emp.codigo.toUpperCase());
    if (!cfg) {
      console.log(`[${emp.codigo}] sin configuración de A3ERP, se salta.`);
      continue;
    }
    const base = `[${cfg.base}]`;

    // Carteras y clientes de esta empresa, para resolver las claves foráneas.
    const comerciales = await getJson(`comerciales?select=id,codigo_erp&empresa_id=eq.${emp.id}`);
    const mapaComercial = new Map(comerciales.map((c) => [norm(c.codigo_erp), c.id]));
    const clientes = await getJson(`clientes?select=id,codigo_erp&empresa_id=eq.${emp.id}`);
    const mapaCliente = new Map(clientes.map((c) => [norm(c.codigo_erp), c.id]));

    const filtro = desde ? `WHERE FECHA >= '${desde}'` : '';
    const cabeceras = (
      await pool.request().query(`
        SELECT IDOFEV, NUMDOC, SERIE, FECHA, FECCADUCI, CODCLI, NOMCLI, CODREP,
               ESTADO, SITUACION, SITUACIONDETALLE, BASE, TOTDOC, TOTMONEDA, CODMON, OBSERVACIONES
        FROM ${base}.dbo.CABEOFEV ${filtro} ORDER BY IDOFEV`)
    ).recordset;

    console.log(`[${emp.codigo}] ${cabeceras.length} ofertas${desde ? ` desde ${desde}` : ''}`);

    const filas = cabeceras.map((c) => ({
      empresa_id: emp.id,
      id_erp: Number(c.IDOFEV),
      numero: c.NUMDOC === null ? null : String(c.NUMDOC),
      serie: norm(c.SERIE) || null,
      fecha: iso(c.FECHA),
      caducidad: iso(c.FECCADUCI),
      codigo_cliente: norm(c.CODCLI) || null,
      nombre_cliente: norm(c.NOMCLI) || null,
      cliente_id: mapaCliente.get(norm(c.CODCLI)) ?? null,
      codigo_comercial: norm(c.CODREP) || null,
      comercial_id: mapaComercial.get(norm(c.CODREP)) ?? null,
      estado: norm(c.ESTADO) || null,
      situacion: norm(c.SITUACIONDETALLE) || norm(c.SITUACION) || null,
      base: num(c.BASE),
      total: num(c.TOTMONEDA),
      total_documento: num(c.TOTDOC),
      moneda: norm(c.CODMON) || null,
      observaciones: norm(c.OBSERVACIONES) || null,
    }));

    let guardadas = 0;
    const ids = [];
    for (let i = 0; i < filas.length; i += LOTE) {
      const trozo = filas.slice(i, i + LOTE);
      const devueltas = await upsert('ofertas', trozo, 'empresa_id,id_erp');
      for (const d of devueltas) {
        ids.push({ id: d.id, idErp: Number(d.id_erp) });
      }
      guardadas += devueltas.length;
    }
    console.log(`[${emp.codigo}] ${guardadas} ofertas guardadas`);

    // Líneas: solo de las ofertas cargadas.
    const porIdErp = new Map(ids.map((x) => [x.idErp, x.id]));
    const lista = [...porIdErp.keys()];
    let lineas = 0;
    const pendientes = [];
    for (let i = 0; i < lista.length; i += 200) {
      const trozo = lista.slice(i, i + 200).join(',');
      const rows = (
        await pool.request().query(`
          SELECT IDOFEV, NUMLINOFE, CODART, DESCLIN, UNIDADES, PRECIO, DESC1, BASE, BRUTO
          FROM ${base}.dbo.LINEOFER WHERE IDOFEV IN (${trozo}) ORDER BY IDOFEV, NUMLINOFE`)
      ).recordset;

      const porOferta = new Map();
      for (const r of rows) {
        const clave = Number(r.IDOFEV);
        const arr = porOferta.get(clave) ?? [];
        arr.push({
          numero_linea: Number(r.NUMLINOFE) || null,
          codigo_articulo: norm(r.CODART) || null,
          descripcion: norm(r.DESCLIN) || null,
          cantidad: num(r.UNIDADES),
          precio: num(r.PRECIO),
          descuento: num(r.DESC1),
          base: num(r.BASE),
          importe: num(r.BRUTO),
        });
        porOferta.set(clave, arr);
      }

      for (const [idErp, arr] of porOferta) {
        const ofertaId = porIdErp.get(idErp);
        if (!ofertaId) continue;
        for (const l of arr) pendientes.push({ ...l, oferta_id: ofertaId });
        lineas += arr.length;
      }
      if (i % 1000 === 0) console.log(`[${emp.codigo}] leídas ${i + 200} de ${lista.length} ofertas…`);
    }

    // Ofertas que no tenían líneas en este lote también se limpian.
    await reemplazarLineas(ids.map((x) => x.id), pendientes);
    console.log(`[${emp.codigo}] ${lineas} líneas guardadas`);
  }
} finally {
  await pool.close();
}

console.log('Ofertas: listo.');
