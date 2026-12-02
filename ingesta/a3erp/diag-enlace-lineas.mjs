/**
 * Diagnóstico: qué identificador de CABEPEDV usan las líneas de albarán (LINEALBA.IDPEDV).
 * Solo lectura.
 * Uso: node --env-file=.env diag-enlace-lineas.mjs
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
    const cols = (await q(`SELECT name FROM ${base}.sys.columns WHERE object_id = OBJECT_ID('${base}.dbo.CABEPEDV')`));
    console.log('CABEPEDV columnas ID: ' + cols.map((c) => c.name).filter((n) => /ID/i.test(n)).join(', '));

    const tieneIdPed = cols.some((c) => c.name === 'IDPEDV');
    const total = (await q(`SELECT COUNT(*) AS n, COUNT(DISTINCT IDPEDV) AS pedidos FROM ${base}.dbo.LINEALBA WHERE IDPEDV IS NOT NULL`))[0];
    console.log(`LINEALBA: ${total.n} líneas · ${total.pedidos} pedidos distintos`);

    const mTot = (await q(`SELECT COUNT(*) AS n FROM ${base}.dbo.LINEALBA l JOIN ${base}.dbo.CABEPEDV c ON c.IDTOT = l.IDPEDV`))[0];
    console.log(`coinciden con CABEPEDV.IDTOT: ${mTot.n}`);

    if (tieneIdPed) {
      const mPed = (await q(`SELECT COUNT(*) AS n FROM ${base}.dbo.LINEALBA l JOIN ${base}.dbo.CABEPEDV c ON c.IDPEDV = l.IDPEDV`))[0];
      console.log(`coinciden con CABEPEDV.IDPEDV: ${mPed.n}`);
      const muestra = (await q(`SELECT TOP 5 l.IDPEDV, c.IDTOT, c.IDPEDV AS CAB_IDPEDV, c.NUMDOC, c.SERIE
                                FROM ${base}.dbo.LINEALBA l LEFT JOIN ${base}.dbo.CABEPEDV c ON c.IDTOT = l.IDPEDV`));
      console.table(muestra);
    } else {
      const muestra = (await q(`SELECT TOP 5 l.IDPEDV, c.NUMDOC, c.SERIE, c.IDTOT
                                FROM ${base}.dbo.LINEALBA l LEFT JOIN ${base}.dbo.CABEPEDV c ON c.IDTOT = l.IDPEDV`));
      console.table(muestra);
    }
  }
} finally {
  await pool.close();
}
