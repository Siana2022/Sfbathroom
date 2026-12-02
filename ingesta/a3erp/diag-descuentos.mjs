/**
 * Diagnóstico: descuentos por defecto de cliente (DESCUENT / DESCUENTESP).
 * Uso: node --env-file=.env diag-descuentos.mjs
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import mssql from 'mssql';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '.');
const a3 = JSON.parse(readFileSync(resolve(raiz, 'config/a3erp.config.json'), 'utf8'));
const e = Object.fromEntries(['MSSQL_HOST', 'MSSQL_PORT', 'MSSQL_USER', 'MSSQL_PASSWORD', 'MSSQL_ENCRYPT'].map((k) => [k, process.env[k] ?? '']));
const pool = await mssql.connect({
  server: e.MSSQL_HOST,
  port: Number(e.MSSQL_PORT || '1433'),
  user: e.MSSQL_USER,
  password: e.MSSQL_PASSWORD,
  options: { encrypt: e.MSSQL_ENCRYPT === 'true', trustServerCertificate: true },
});
const q = async (sql) => {
  try {
    return (await pool.request().query(sql)).recordset;
  } catch (err) {
    return [{ error: err.message }];
  }
};
try {
  for (const emp of a3.empresas) {
    const base = `[${emp.base}]`;
    console.log(`\n===== ${emp.codigo} =====`);
    for (const tabla of ['DESCUENT', 'DESCUENTESP']) {
      const cols = await q(`SELECT name FROM ${base}.sys.columns WHERE object_id = OBJECT_ID('${base}.dbo.${tabla}') ORDER BY column_id`);
      console.log(`\n${tabla} columnas: ` + cols.map((c) => c.name).join(', '));
      const total = await q(`SELECT COUNT(*) AS n FROM ${base}.dbo.${tabla}`);
      console.log(`filas: ${total[0]?.n ?? '?'}`);
      const muestra = await q(`SELECT TOP 5 * FROM ${base}.dbo.${tabla}`);
      console.table(muestra);
    }
  }
} finally {
  await pool.close();
}
