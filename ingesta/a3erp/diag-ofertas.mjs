/**
 * Diagnóstico (solo lectura): ¿dónde están las OFERTAS (presupuestos) en A3ERP?
 *
 * Imprime UNA LÍNEA POR TABLA para que quepa en una captura:
 *   tabla | filas | columnas separadas por comas
 *
 * Uso: node --env-file=.env diag-ofertas.mjs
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
    console.log(`\n=== ${emp.codigo} ===`);

    const tablas = (
      await pool.request().query(`SELECT TABLE_NAME AS t FROM ${base}.INFORMATION_SCHEMA.TABLES
                                  WHERE TABLE_TYPE = 'BASE TABLE'
                                    AND (TABLE_NAME LIKE '%OFE%' OR TABLE_NAME LIKE '%OPV%' OR TABLE_NAME LIKE '%PRESU%')
                                  ORDER BY TABLE_NAME`)
    ).recordset.map((r) => r.t);

    const cabs = (
      await pool.request().query(`SELECT TABLE_NAME AS t FROM ${base}.INFORMATION_SCHEMA.TABLES
                                  WHERE TABLE_TYPE = 'BASE TABLE' AND (TABLE_NAME LIKE 'CABE%' OR TABLE_NAME LIKE 'LIN%')
                                  ORDER BY TABLE_NAME`)
    ).recordset.map((r) => r.t);

    console.log('CABE/LIN: ' + cabs.join(' '));

    if (tablas.length === 0) {
      console.log('Sin tablas con OFE/OPV/PRESU');
    }

    for (const t of tablas) {
      const cols = (
        await pool.request().query(`SELECT COLUMN_NAME AS c FROM ${base}.INFORMATION_SCHEMA.COLUMNS
                                    WHERE TABLE_NAME = '${t}' ORDER BY ORDINAL_POSITION`)
      ).recordset.map((c) => c.c);
      const total = (await pool.request().query(`SELECT COUNT(*) AS n FROM ${base}.dbo.[${t}]`)).recordset[0]?.n;
      console.log(`${t} | ${total} | ${cols.join(',')}`);
    }
  }
} finally {
  await pool.close();
}

console.log('\nFIN');
