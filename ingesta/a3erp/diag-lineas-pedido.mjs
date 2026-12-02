/**
 * Diagnóstico (solo lectura): ¿dónde están las líneas del PEDIDO en A3ERP?
 *
 * Las líneas que carga `vuelo-lineas-pedido.mjs` vienen de LINEALBA (albaranes),
 * así que los pedidos pendientes (sin albarán) se quedan sin detalle.
 *
 * Uso: node --env-file=.env diag-lineas-pedido.mjs
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import mssql from 'mssql';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '.');
const a3 = JSON.parse(readFileSync(resolve(raiz, 'config/a3erp.config.json'), 'utf8'));
const e = Object.fromEntries(
  ['MSSQL_HOST', 'MSSQL_PORT', 'MSSQL_USER', 'MSSQL_PASSWORD', 'MSSQL_ENCRYPT'].map((k) => [k, process.env[k] ?? '']),
);

const pool = await mssql.connect({
  server: e.MSSQL_HOST,
  port: Number(e.MSSQL_PORT || '1433'),
  user: e.MSSQL_USER,
  password: e.MSSQL_PASSWORD,
  options: { encrypt: e.MSSQL_ENCRYPT === 'true', trustServerCertificate: true },
});

try {
  for (const emp of a3.empresas) {
    const base = `[${emp.base}]`;
    console.log(`\n================ ${emp.codigo} (${emp.base}) ================`);

    const tablas = (
      await pool.request().query(`SELECT TABLE_NAME AS t FROM ${base}.INFORMATION_SCHEMA.TABLES
                                  WHERE TABLE_NAME LIKE '%LIN%' AND (TABLE_NAME LIKE '%PED%' OR TABLE_NAME LIKE '%PEDV%')
                                  ORDER BY TABLE_NAME`)
    ).recordset.map((r) => r.t);

    if (tablas.length === 0) {
      console.log('No hay tablas de líneas de pedido con ese patrón.');
      continue;
    }

    for (const t of tablas) {
      const cols = (
        await pool.request().query(`SELECT COLUMN_NAME AS c, DATA_TYPE AS d FROM ${base}.INFORMATION_SCHEMA.COLUMNS
                                    WHERE TABLE_NAME = '${t}' ORDER BY ORDINAL_POSITION`)
      ).recordset;
      const total = (await pool.request().query(`SELECT COUNT(*) AS n FROM ${base}.dbo.[${t}]`)).recordset[0]?.n;
      console.log(`\n${t} — ${total} filas`);
      console.log(`columnas: ${cols.map((c) => `${c.c}:${c.d}`).join(', ')}`);
      const muestra = (await pool.request().query(`SELECT TOP 3 * FROM ${base}.dbo.[${t}]`)).recordset;
      console.table(muestra);
    }
  }
} finally {
  await pool.close();
}

console.log('\nListo. Solo lectura.');
