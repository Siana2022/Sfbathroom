# Backlog

Orden sugerido, no estricto — reordena si el cliente marca otra prioridad.

## 0. Auditoría de seguridad (7 sep 2026)

Auditoría externa de repo vs producción (`dgbxualxhrbbqglvxtxq`). Estado:
- [x] **H-1 (crítico)** — 5 vistas (`v_aging`, `v_saldo_clientes`, `v_stock_cobertura`,
      `v_consumo_diario`, `v_coste_completo_por_lote`) corrían sin `security_invoker` y
      esquivaban la RLS. Aplicada la migración `0007` (alter view set). Verificado: las 6
      vistas muestran `["security_invoker=true"]`.
- [ ] **H-2 (alto)** — deriva de migraciones: `supabase_migrations.schema_migrations` solo
      registra 0001–0002 con el esquema real al 0006. Fijar con
      `supabase migration repair --status applied 0003 0004 0005 0006`. Ojo: la 0006 ya
      lleva `ON CONFLICT`, no duplicaría seeds.
- [ ] **H-3 (medio)** — `auth_role()`/`auth_comercial_id()` expuestas vía RPC. Diferido:
      mover a esquema `private` (toca todas las políticas RLS).
- [ ] **H-4 (bajo)** — activar Leaked Password Protection en Supabase Auth (un clic).
- [x] **H-5 (bajo)** — CI: `opencode.yml` fijado a SHA `02a167e0…` (v1.18.29).

## 0a. Auditoría de fórmulas y KPIs (sep 2026) — RESUELTA

Auditoría externa de cálculos en `lib/datos/` y vistas SQL. Aplicada en commit de auditoría.
Migración `0010` pendiente de aplicación por el cliente. Hallazgos corregidos:

| # | Hallazgo | Archivo(s) | Fix |
|---|----------|------------|-----|
| 1 | Abonos sumados en vistas temporales | `vistas.ts` | `netaDeDocumento()` unificada |
| 2 | Aging ignora `plazo_pactado_dias` | `v_aging` (0010) | `dias_mora = hoy − (fecha + plazo)` |
| 3 | Dos DSO distintos | `cobros.ts`, `financiero/page.tsx` | DSO unificado: saldo ÷ neta12m |
| 4 | "recuperados" cuenta fugas | `clientes.ts` | Recuperados = vuelven tras parón |
| 5 | Margen ignora abonos/descuento pie/rappel | `margen.ts`, `actividad.ts` | Incluye abonos, factor de descuento |
| 6 | Margen usa coste simple | `margen.ts` | Usa `v_coste_completo_por_lote` como fallback |
| 7 | Aging no netea abonos | `v_aging` (0010) | Abonos vinculados + sueltos incluidos |
| 8 | Alternativas de proveedor por familia | `concentracion.ts` | Filtra por misma familia |
| 9 | % concentración inflados | `concentracion.ts` | Firmas abono en líneas |
| 10 | `.slice(0,10)` descartado | `clientes.ts` | Asignación in-place |
| 11 | `ANIO=2026` hardcodeado | `financiero/page.tsx` | `new Date().getFullYear()` |

Creada función central `lib/datos/neta.ts` (`netaDeDocumento`, `signoDocumento`).
Creado `scripts/smoke-kpis.mjs` para validación automática.

## 0. Migración del cuadro de mando (0003)
- [x] Aplicar `0003` en Supabase (hecho por el cliente).
- [x] Aplicar `0004` (fix recursión RLS + escalada de rol) y crear superusuarios.
- [x] Shell de navegación con los 11 bloques y selector de empresa.

## 0b. Datos de demostración
- [x] Cargar `docs/datos-demo.sql` en el SQL editor (escenario ficticio generado por
      `scripts/datos-demo.mjs`: 3 comerciales, 16 clientes, 7 familias, 36 artículos,
      655 facturas, pedidos, compras a China, stock, cobros, incidencias, presupuesto).
      Es reejecutable (`on conflict do nothing`) y no toca `profiles`/auth.
- [x] Construir las páginas de los 11 bloques con datos (commits `e902c4b` y `44045d3`).
      Marketing y Financiero siguen como placeholder (sin tablas con datos demo).

## 0c. Cobertura del Word (`docs/especificacion-comercial.md`) — estado a `44045d3`

Matriz de lo que pide la especificación frente a lo construido. Los niveles base de cada
bloque están; quedan los análisis avanzados, filtros y vistas. Marcar aquí el avance.

### Transversal
- [x] Multiempresa (selector `sfb_empresa`, app-side; esquema con `empresa_id`).
- [x] Perfiles de acceso por RLS (7 roles).
- [x] Dimensiones en esquema: tiempo, cliente, geografía, comercial, producto, marca/canal,
      documento.
- [x] Filtros cruzados por dimensión en cada bloque (URL params cliente/comercial/familia/
      marca/fechas; `lib/datos/filtros.ts` + `components/Filtros.tsx`, aplicados en las 10
      páginas de datos, commit `fb64a4c`).
- [x] Exportación de cualquier vista a Excel: helper `lib/csv.ts` + componente
      `DescargarExcel` en Facturación, Clientes, Margen, Alertas, Pedidos, Stock,
      Concentración, Crédito-Cobro, Calidad, Canal y Marca y Actividad comercial.
- [x] Drill-down hasta el documento origen (factura, línea, pedido) — `app/documentos`,
      `lib/datos/documentos.ts` (commit `0daedbd`): listado paginado y filtrable de
      facturas/abonos/notas de cargo y detalle con líneas (artículo, familia, marca),
      pedido de origen, albarán y abonos cruzados. La parte <i>documental</i> (enlaces al
      ERP) seguirá dependiendo del conector A3ERP.
- [x] Asistente BI (prototipo) — widget flotante (`components/ChatIA.tsx`),
      `app/api/chat/route.ts`, `lib/agente/` (tools + agent loop). Herramientas iniciales:
      ventas por mes, evolución anual, top clientes, desglose variación, detalle clientes,
      impagos. Requiere `ANTHROPIC_API_KEY` en Vercel. Documentación completa en
      `docs/asistente-ia.md`.
- [ ] Consolidada de holding (SF + DOT + Fuxsabany en un mismo número).
- [x] Vistas semanal (ISO) y diaria; 12 meses rodantes y proyección de cierre (Q26) — página
      de facturación (`lib/datos/vistas.ts`, `app/facturacion`).
- [x] Cerrar reglas de negocio 0.2 con dirección (portes a parte, cliente activo 12M, perdido
      12M sin facturar tras 12M con, tipo de cambio del pedido) — ver
      `docs/cuestionario-cliente.md` Q1–Q4, Q7 y Q8–Q19 (umbrales confirmados).
- [x] Definir umbrales de alertas iniciales (confirmados Q8–Q19) y hacerlos configurables
      desde interfaz: migración `0006` siembra `alertas_config`; `app/configuracion` con
      editor (solo admin/direccion por RLS); `lib/datos/alertas.ts` usa los umbrales
      configurados. Queda aplicar `0006`.
- [~] Márgenes visibles solo para dirección/financiero: migración `0005` (vista margen con
      `security_invoker` + RLS) y gating por rol en `app/margen`. Aplicada por el cliente.
- [x] Aviso de clientes no activos (Q2) visible en la página de clientes y como señal en
      `lib/datos/alertas.ts` (señal "Clientes activos sin pedidos en 12 meses").
- [x] Coste de transporte anual como métrica propia, fuera de la neta (Q1).

### Bloques
- B1: [x] métricas base + mensual vs previo + presupuesto. [x] análisis de variación en
      página (tarjetas "¿De dónde viene la variación" y "Efecto por tipo de cliente"),
      semanal/diaria/12M/proyección, desvío presupuesto por comercial/cliente/familia
      (`lib/datos/desvioPresupuesto.ts`, commit `fb64a4c`).
- B2: [x] ticket medio de pedido, cartera por fecha solicitada, motivo de anulación,
      modificaciones, plazo pedido→entrega, cumplimiento de fecha prometida (commit del
      paquete Ciclo de crédito).
- B3: [x] margen por unidad, por factura (tramos), por comercial, por marca/canal/país y
      cliente, matriz margen×rotación, ranking por margen, erosión de tarifa, evolución
      mensual. [ ] evolución 12M rodante con alerta ya cubierta en B11 (señal de margen por
      debajo de objetivo); añadir filtros cruzados cuando estén (transversal).
- B4: [x] valor, en tránsito, cobertura media, roturas, bajo punto. [x] rotación, fill rate,
      venta perdida, stock muerto/baja rotación, propuesta de aprovisionamiento, cruce
      cobertura×cartera. [ ] cobertura por estacionalidad y evolución mensual del inmovilizado
      (necesitan histórico de fotos de stock desde A3ERP, ver `docs/exportacion-a3erp.md`).
- B5: [x] matriz cliente×familia, semáforo de fuga, definiciones Q2/Q3 aplicadas (activo por
      pedido 12M, aviso de clientes sin actividad, perdido 12M), evolución individual por
      delta (12M vs 12M previos), cohortes mensuales con retención.
- B6: [x] margen y unidades por segmento, crecimiento YoY, peso 12M en rodante, diferencial
      de margen SB vs MB, marca blanca por cliente-fabricante (`lib/datos/canalMarca.ts` +
      página canal-y-marca, incluida exportación a Excel).
- B7: [x] top 20, concentración de producto (3 familias / 20 refs / nº refs que dan el 80%),
      concentración geográfica por país, matriz cliente×familia de riesgo, riesgo de
      proveedor (chino, sin alternativas, plazos reales y pactados vs 75 días).
- B8: [x] desvío DSO vs 30 días, DSO por cliente y su evolución, riesgo vivo vs límite de
      crédito (commit del paquete Ciclo de crédito); cobertura de seguro de crédito a la
      espera de Q23. [ ] impagos/devoluciones de efectos (manual vía Excel, Q24).
- B9: [x] facturación, clientes, descuento medio, pedidos por persona. [x] margen aportado,
      cumplimiento presupuesto (vs `presupuesto` acumulado), nuevos/perdidos frente al año
      anterior, saturación por comercial (umbrales configurables `comerciales.saturacion_*`).
      [ ] carga SF+DOT consolidada (depende de cargar datos DOT en demo).
- B10: [x] devoluciones por referencia y familia en unidades, margen perdido, incidencias por
      motivo/cliente/estado. [ ] plazo de resolución (funciona en la página, pero los datos
      demo no traen `fecha_cierre`; con A3ERP ya se puede nutrir, Q29). [ ] devoluciones por
      lote (requiere que A3ERP mariage lote en línea de factura).
- B11: [x] señales calculadas + alertas_generadas. [x] umbrales configurables desde interfaz
      (`app/configuracion` + migración `0006`, aplicada); [x] disparadores restantes calculados desde la
      configuración (saturación Q6, proveedor con retraso, DSO al alza, familia dependiente de
      cliente, erosión de precio, clientes no activos Q2). [~] envío por correo y generación
      automática de `alertas_generadas`: infraestructura lista (`app/api/alertas/enviar/route.ts`
      + `lib/datos/email.ts` vía Resend + log `alertas_correos_enviados` en `0008`); falta
      fijar `RESEND_API_KEY`, `ALERTAS_EMAIL_TO`, `ALERTAS_CRON_SECRET` y programar el cron.
- B12: [x] cuadros de mando por perfil y cadencia (operativa/comercial/estratégica/holding)
      + consolidada de holding por estado (commit `7c8db83`).

## 1. Autenticación y perfiles
- [x] Activar Supabase Auth (email/password basta, es un único usuario por ahora).
- [x] Página de login en Next.js + middleware que proteja todas las rutas salvo `/login`.
- [x] Shell de navegación con los 11 bloques y selector de empresa (commit `292fd7a`).
- [x] Migración `0004` aplicada (fix recursión RLS + cierre de escalada de rol).
- [x] PWA (manifest, service worker, iconos, theme-color) — pedida por el cliente el 7 sep 2026.
- [~] Usuarios creados por el cliente vía Authentication → Users (trigger crea `profiles` con
      rol `lectura`); falta asignar rol/cartera con `docs/asignar-roles-usuarios.sql` y
      verificar la matriz (`docs/usuarios-y-roles.md`).
- [x] Dar de alta al responsable con rol `admin` en `profiles` (se le deja el UPDATE en la
      propia página `/admin` y en `docs/tareas-para-usuario.md`).
- [x] Pantalla de administración de usuarios (`/admin`, página protegida por rol admin vía
      RPC `admin_listar_usuarios()` — migración `0008`, `security definer` y gated). Muestra
      email, rol y cartera; el cliente sigue llevando el alta/baja en Auth.

## 2. Conector A3ERP → Supabase
- [ ] Conseguir del cliente: servidor, nombre de base de datos y credenciales SQL Server
      (mirar el `.pbix` actual como atajo — ver `arquitectura.md`).
- [ ] Confirmar accesibilidad de red (VPN / regla de firewall para la IP de n8n).
- [ ] Identificar qué cubos de BI existen en su instalación de A3ERP además del de Ventas
      (¿hay uno de stock/almacén? si no, escribir la consulta SQL directamente contra las
      tablas del ERP).
- [ ] Workflow n8n nocturno: extrae ventas/stock, transforma y hace upsert en `facturas`,
      `factura_lineas`, `clientes`, `comerciales`, `articulos`, `stock_actual`,
      `stock_movimientos`, y (tras la 0003) `pedidos`, `pedido_lineas`, `compras`,
      `compra_lineas`, `stock_en_transito`, `cobros` vía Supabase REST (`service_role key`).
- [ ] Manejar abonos/devoluciones (el cliente confirmó que existen y deben restarse).

## 2a. Incidencia duplicación / pérdida de líneas A3ERP (oct 2026) — RESUELTA
- [x] Diagnóstico: fan-out en `LEFT JOIN ARTICULO` (`CODART` no único) → líneas repetidas
      y sumas infladas. Detalle en `docs/a3erp-mapeo-ventas.md`.
- [x] Fix de raíz en `ingesta/a3erp/config/a3erp.config.json`: `OUTER APPLY (SELECT TOP 1 …)`
      para `ARTICULO` y `REPRESEN` (commit `610127f`). Evita que la ingesta vuelva a duplicar.
- [x] **NO volver a ejecutar el dedup `0025` (`a3erp.deduplicar_lineas()`)**: borraba líneas
      **legítimamente repetidas** (misma factura+artículo+cantidad+precio+base), no solo
      duplicados de fan-out → pérdida de unidades y base de línea. Las líneas malas de la
      0025 las recupera la **reconciliación completa** (`facturas_replace` rehace docs y líneas).
- [x] Config copiado al PC y `npm run reconciliacion` de las 3 empresas ejecutada **sin** dedup
      (SF 1555 docs · FUX 34022 · DOT 1843).
- [x] **Verificado contra el ERP** (`ingesta/a3erp/diag-unidades.mjs`): app = ERP exactamente
      (Δ0) en SF/FUX/DOT. Capítulo de unidades cerrado. (El "objetivo" 33.816/14.648/30.712 era
      una medición hasta el 5-oct; la app va hasta el 14-oct.)
- [ ] Confirmar con el cliente el mapeo del nº de factura anulada (`NRO_ANULADA`, hoy `NULL`
      → `factura_anula_id` siempre nulo).

## 2b. Ingesta automática en el PC (oct 2026) — funcionando
- [x] `ingesta/a3erp/bin/` con `ingesta-diaria.bat`, `ingesta-semanal.bat` y
      `programar-tareas.bat`; tareas `sfbathroom-Ingesta-Diaria` (L–S 22:00) y
      `sfbathroom-Ingesta-Semanal` (domingos 22:00). Probado en el PC: las 3 empresas OK.
      Detalle en `docs/a3erp-ops-pc-red.md`.
- [ ] **Aviso por correo si falla una empresa — verificar `sfbathroom.com` en Resend**
      (hoy responde `403 The sfbathroom.com domain is not verified`). Endpoint
      `app/api/jobs/aviso-ingesta` + `src/notificar.mjs` ya listos; faltan los 3 registros DNS
      en Hostinger (`send` y `resend._domainkey`, no tocan web ni correo). Hasta entonces el
      fallo solo queda en el log. **Aparcado por decisión del cliente (14 oct 2026).**
- [ ] Menor: log del `.bat` con mojibake en PowerShell (codificación); cosmético.


## 3. Margen por producto
- [ ] Cargar compras desde A3ERP en `compras`/`compra_lineas` (coste real por lote — la vista
      `v_coste_completo_por_lote` reparte flete/aduana/seguro/transporte y roturas; es la base
      del margen a partir de la 0003).
- [ ] Si no hay compras importables todavía, alimentar `articulos.coste_unitario` como coste
      de referencia provisional (mismo conector que ventas).
- [ ] Validar si hace falta descontar costes indirectos (transporte, comisión comercial) del
      margen — el cliente dijo "se verá cuando conectemos", no está cerrado.
- [ ] Construir vistas/páginas de margen agregado por pedido, cliente y comercial (hoy solo
      existe por artículo vía `v_margen_por_articulo`).

## 4. Stock
- [ ] Definir alertas de rotura de stock (prioridad del cliente sobre solo visibilidad).
- [ ] Decidir mecanismo: ¿tabla + cron diario que compara contra un umbral mínimo por
      artículo, notificación por email/Slack?

## 5. Marketing Mix Modeling
- [ ] Conseguir el Excel histórico (>10 años) del departamento financiero.
- [~] Diseñar el import (manual vs. automatizado) a `marketing_inversion` /
      `ventas_semanales` — página `/marketing` documenta tablas y proceso; falta el Excel.
- [ ] Fase posterior (no en el alcance inmediato): modelo MMM real (p. ej. PyMC-Marketing,
      como en el proyecto SianaHub/SianaPredict) una vez haya datos cargados.

## 6. Financiero
- [~] Definir con el cliente los KPIs concretos a mostrar (liquidez, EBITDA, DSO, ratio de
      endeudamiento — no calculan ninguno hoy). Propuesta de 10 KPIs montada en `/financiero`
      (+ DSO estimado en vivo con datos reales de facturas/cobros); falta validación del cliente.
- [~] Diseñar el proceso de import desde Excel/PDF de la gestoría (sin API disponible) —
      documentado en la página `/financiero`; falta el Excel.
- [ ] Cargar 3-5 ejercicios históricos de `financiero_cuentas_anuales`.

## 7. General
- [x] Vincular este repo a GitHub y desplegar automáticamente en cada push (Vercel).
- [ ] Evaluar si en algún momento compensa activar "Link API | a3ERP" (tiempo real, de pago)
      en vez del workflow n8n nocturno — no es necesario mientras la actualización diaria
      sea suficiente para el cliente.

## 8. Rentabilidad real por lote / contenedor (idea aparcada)
- [ ] Cruzar compra → stock → venta por `LOTE` (nº de contenedor) para calcular el coste
      real de traer cada lote (compra + flete + aduana + transporte interior) y su margen.
- Estado: lote vacío en A3ERP a día de hoy. No implementar hasta que el cliente empiece a
  rellenarlo. Antes hay que validar con `diag-lotes.mjs` que compras (`LINEFACC`),
  ventas (`LINEFACT`) y stock (`STOCKALM`) guardan el mismo lote.

## 9. Semáforo de fuga de clientes — revisar configuración (anotado 27 nov 2026)

Pregunta abierta del cliente: **«el semáforo de fuga, ¿cómo está configurado?»**, con la idea
de ajustarlo. Hoy vive en `lib/datos/clientes.ts` (`calcularClientes`) y funciona así:

- Mide **días desde la última factura** (no desde el último pedido), sobre las facturas de los
  últimos 2 años.
- `frecuencia` = media de días entre facturas: `(última − primera) / (nº facturas − 1)`.
- Niveles: `diasSin ≤ frecuencia` → verde; hasta `2,5 × frecuencia` → ámbar; por encima → rojo.
  Con **una sola factura** no hay frecuencia: ámbar si lleva más de **90 días**.
- Solo clientes `estado = 'activo'`, solo los que no están en verde, ordenados por días sin
  facturar y **máximo 15**.

Puntos flojos detectados:

1. **Facturas, no pedidos**: un cliente que pide pero se factura a mes vencido puede salir en
   rojo sin estar en riesgo (y al revés, pedidos sin facturar no cuentan).
2. **Frecuencia = media simple**: no contempla estacionalidad (ferias, campaña de baño).
3. **Umbrales fijos en código** (90 días y 2,5×): no pasan por la tabla de umbrales
   configurables que sí usan las alertas.
4. **Ventana de 2 años**: con poco histórico la frecuencia no es fiable.
5. En la vista consolidada de clientes (pestaña «Todas») no se muestra; el semáforo es por empresa.

Opciones para cuando se retome: llevar los umbrales a configuración (como `alertas_config`),
medir por pedidos en lugar de facturas, o introducir estacionalidad en la frecuencia.

## 10. Notas de Zoho sin cliente: BAÑOS CIEN (27 nov 2026)

Tras importar Zoho quedan **19 interacciones pendientes**: 17 llamadas y 2 notas. Las dos
notas cuelgan de «BAÑOS CIEN» (una de una visita y otra de una llamada), y **en A3ERP no
existe ningún cliente con ese nombre**: hay `BAÑOS 10`, `BAÑOS DEL DUERO`, `BAÑOS BARCOS`,
`ANOVA BAÑOS`… pero ninguno es ese.

Decisión: **no hacer matching difuso**. Con veinte clientes que empiezan por «BAÑOS», la
probabilidad de asignarla al cliente equivocado es alta, y un historial mal colgado es peor
que uno pendiente. Se quedan en *Interacciones pendientes* hasta que el cliente confirme si
BAÑOS CIEN es un prospecto de Zoho o una ficha que falta en A3ERP. Si se crea la ficha, basta
volver a lanzar el importador: el cruce las casa solo.

**Relacionado (A3ERP no aporta notas):** la ingesta de clientes lee `__CLIENTES` +
`__ORGANIZACION` y trae nombre, NIF, dirección, teléfono, email y comercial, pero **no
ningún campo de notas u observaciones**. Hoy las únicas notas que llegan son las de Zoho;
las internas (`clientes_notas`) se escriben en la app. Si A3ERP tiene observaciones de
cliente, hay que añadirlas al mapeo y decidir si van como campo del cliente o como
`interacciones` tipo nota.

## 11. Visitas de A3ERP (`REPVISITAS`) — sin datos (2 dic 2026)

Se comprobó la tabla en las tres bases con `ingesta/a3erp/diag-visitas.mjs`: existe y tiene
las columnas esperadas (`CODCLI`, `CODREP`, `FECHA`, `INICIO`, `FIN`, `NOTA`,
`OBSERVACIONES`, `TIEMPO`, `FINALIZADA`), pero **0 filas en SF, FUX y DOT**.

El cliente no usa el módulo de visitas del ERP. No hay nada que importar al timeline, así que
el punto queda **cerrado hasta que empiecen a usarlo**. Si algún día lo usan, el mapeo es
directo: `CODCLI` → cliente, `CODREP` → comercial, `FECHA` + `NOTA`/`OBSERVACIONES` → nota.

Alternativa si se quieren ver visitas: importar los `Events` de Zoho (hay muy pocos) como
reuniones en la agenda.

## 12. Migraciones recuperadas a `main` (2 dic 2026)

Estaban aplicadas en producción pero solo existían en ramas sin mergear. Ya están en el repo,
con los scripts de ingesta alineados:

- **`0080_tarifas_precios.sql`** — tablas `tarifas` y `precios_especiales`.
- **`0083_enlace_lineas_pedido.sql`** — `pedidos.id_pedido_erp` y RPC de líneas por `IDPEDV`.
  Con ella, `vuelo-pedidos.mjs` envía `id_pedido_erp` y `vuelo-lineas-pedido.mjs` también.
- **`0089_origen_precio.sql`** — `pedido_lineas.origen_precio`; la ingesta ya lo envía.

**`0037` de la rama `feat/acceso-comercial` no se recupera**: el número ya lo ocupa
`0037_indices_rendimiento_multiempresa` en `main`, y reaplicarla revertiría las políticas de
`interacciones` que fija la `0095`. Queda en su rama, documentado aquí.

Orden de aplicación en Supabase: `0080`, `0083`, `0089` **antes** de volver a lanzar
`vuelo-pedidos.mjs` y `vuelo-lineas-pedido.mjs`.

## 13. Descuentos por cliente (2 dic 2026)

Diagnóstico con `diag-descuentos.mjs`:

- `DESCUENT`: **vacía en SF y FUX**. En DOT hay 74 filas, pero son reglas por **familia de
  artículo y familia de cliente** (`FAMART`/`FAMCLI`, tipo `CF`/`FF`), no descuentos por cliente.
- `DESCUENTESP`: vacía en las tres.
- El descuento por cliente está en **`__CLIENTES.DESC1..DESC4`**.

Por eso se ingiere desde la ficha (`0101`): columnas `clientes.descuento_1..4`, que la app
muestra en la ficha, bloque «Tarifas y precios», y `vuelo-clientes-credito.mjs` las envía.

Las reglas por familia de DOT quedan **fuera**: si algún día se quieren usar para explicar el
precio, hay que decidir cómo se cruzan con `pedido_lineas.origen_precio`.
