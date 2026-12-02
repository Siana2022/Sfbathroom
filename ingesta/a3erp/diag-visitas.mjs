/**
 * Diagnóstico (solo lectura): visitas de A3ERP (REPVISITAS).
 *
 * Muestra columnas, número de filas, años con datos y 10 visitas recientes, para
 * saber si se pueden llevar al timeline del cliente.
 *
 * Uso: node --env-file=.env diag-visitas.mjs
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

const TABLA = 'REPVISITAS';

try {
  for (const emp of a3.empresas) {
    const base = `[${emp.base}]`;
    console.log(`\n================ ${emp.codigo} (${emp.base}) ================`);

    const cols = (
      await pool
        .request()
        .query(`SELECT COLUMN_NAME AS c, DATA_TYPE AS t FROM ${base}.INFORMATION_SCHEMA.COLUMNS
                WHERE TABLE_NAME = '${TABLA}' ORDER BY ORDINAL_POSITION`)
    ).recordset;
    if (cols.length === 0) {
      console.log(`No existe ${TABLA} en esta base.`);
      continue;
    }
    console.log(`columnas: ${cols.map((c) => `${c.c}:${c.t}`).join(', ')}`);

    const total = (await pool.request().query(`SELECT COUNT(*) AS n FROM ${base}.dbo.[${TABLA}]`)).recordset[0]?.n;
    console.log(`filas: ${total}`);
    if (!total) continue;

    const consulta = async (titulo, sql) => {
      try {
        console.log(titulo);
        console.table((await pool.request().query(sql)).recordset);
      } catch (err) {
        console.log(`${titulo} (no disponible: ${err.message})`);
      }
    };

    await consulta(
      'Visitas por año:',
      `SELECT YEAR(FECHA) AS anio, COUNT(*) AS n FROM ${base}.dbo.[${TABLA}] GROUP BY YEAR(FECHA) ORDER BY anio DESC`,
    );
    await consulta('Últimas 10 visitas:', `SELECT TOP 10 * FROM ${base}.dbo.[${TABLA}] ORDER BY FECHA DESC`);
  }
} finally {
  await pool.close();
}

console.log('\nListo. Solo lectura.');
