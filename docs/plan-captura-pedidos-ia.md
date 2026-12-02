# Plan — Captura de pedidos por correo con IA (borrador para A3ERP)

> Estado: **propuesta** (2-dic-2026). No construye nada todavía. La parte de correo
> depende de un permiso en el Microsoft 365 del cliente (ver Fase 0).

## 1. La idea en una frase

El comercial sigue recibiendo sus pedidos por correo **como siempre**. La app los
**muestra dentro del sistema**, avisa de **"nuevo pedido"**, y la **IA le prepara el
pedido en borrador** (cliente, artículos, cantidades, entrega, observaciones). El
comercial revisa ese borrador y lo **graba él mismo en A3ERP**.

## 2. Qué NO cambia (importante)

- Los **clientes siguen escribiendo a cada comercial** igual que ahora. No se les pide nada.
- **A3ERP no se toca**: la app **no escribe** en A3ERP (eso necesitaría el "Link API" de
  pago). Aquí la app solo **lee correo** y **prepara un borrador**; graba la persona.
- La conexión actual de ingesta de ventas (solo lectura) sigue como está.

## 3. Cómo encaja técnicamente (opción elegida: A)

- **Leer el buzón 365 de cada comercial** a través de **Microsoft Graph** (la puerta
  oficial de Microsoft 365), con permiso de **solo lectura** y **acotado** a esos buzones.
- La app ya sabe **quién es cada comercial** (roles/RLS), así que **cada uno verá solo lo
  suyo** sin trabajo extra.
- La IA solo **procesa** los correos para detectar pedidos; **solo se guardan los que son
  pedidos**, el resto se ignora y no se almacena.

## 4. Las 3 piezas

- **🅰 Entrada de correos** — conexión de lectura a los buzones (Microsoft Graph).
- **🅱 El cerebro (IA)** — lee el correo **y sus adjuntos** (PDF, fotos, correos anidados)
  y saca el borrador. Lo que no esté claro lo marca como **"dudoso"** para que el comercial
  confirme.
- **🅲 La pantalla** — una bandeja de "Pedidos" con el aviso "nuevo", el borrador editable
  y el botón de "marcar como grabado".

## 5. Qué saca la IA (ya validado con vuestros ejemplos reales)

Probado con correos reales del buzón:

| Ejemplo | Empresa | Cómo venía | Resultado |
|---|---|---|---|
| Blob (David Ros) | FUX | PDF + tabla con **códigos** (`9TCOC…`) | Alta fiabilidad (trae código) |
| Veca (Nicoletta) | FUX | Texto libre, **sin códigos** | Bien, pero hay que **emparejar** descripción→código |
| Tarazona / clientes DOT | DOT | **Varios pedidos** en un correo + adjuntos | Trocea y lee adjuntos; algunos sin código |

La IA saca de forma fiable: **cantidades, descripción, fechas de entrega, observaciones**.
Lo que **marca como dudoso**: el **artículo exacto** cuando no hay código, y **qué cliente**
es (el que reenvía suele ser el comercial, no el cliente). Los **precios** no hacen falta
(salen de la tarifa, no del correo).

## 6. Plan por fases

- **Fase 0 · Desbloqueo 365 (prerrequisito).** Permiso de lectura acotado en vuestro 365.
  *Sin esto no se puede construir ni probar la parte de correo.* (Ver sección 7.)
- **Fase 1 · Bandeja de pedidos (MVP).** Dentro de la app, el comercial ve sus correos de
  pedido, con aviso **"nuevo"**, y puede abrir el correo y sus adjuntos. Cada comercial, lo
  suyo (RLS).
- **Fase 2 · Borrador con IA.** La IA extrae el borrador (cliente, líneas, cantidades,
  entrega, observaciones), lo empareja con los **artículos ya cargados** en la app y marca
  los dudosos. Borrador **editable**.
- **Fase 3 · Flujo de trabajo.** Estados del pedido (nuevo → en revisión → **grabado en
  A3ERP**), histórico, y ayudas para copiar los datos al grabar.
- **Fase 4 · (Opcional / futuro).** Más correo dentro de la app (responder, carpetas), y/o
  el **Link API** de A3ERP para que el pedido confirmado **se grabe solo** (ya sin teclear).

## 7. Petición para quien administre el Microsoft 365

Para la Fase 0, el administrador de 365 tendría que:

1. **Registrar una aplicación** en Entra ID (Azure AD) para la app de sfbathroom.
2. Darle el permiso de **Microsoft Graph `Mail.Read`** de tipo **aplicación**, y
   **acotarlo con una "Application Access Policy"** para que lea **solo los buzones de los
   comerciales** (no toda la empresa).
3. Dar el **consentimiento de administrador** a ese permiso.
4. Entregarnos: **Tenant ID**, **Client ID**, **Client secret** (clave) y la **lista de
   buzones** (direcciones de correo de los comerciales).

> Es un patrón estándar y seguro de Microsoft 365; el acceso queda limitado a los buzones
> indicados y es de **solo lectura**.

## 8. Privacidad / transparencia

- Acceso **limitado** a los buzones de los comerciales (no al resto de la empresa).
- **Solo se guardan los correos que son pedidos**; lo demás se ignora.
- Conviene **avisar a los comerciales** de que la herramienta mira su correo para detectar
  pedidos.

## 9. Decisiones y datos pendientes

- **¿Quién administra el 365** (interno de sfbathroom o partner externo)?
- **Lista de comerciales y sus buzones** a incluir.
- Confirmar el alcance de la **Fase 1** antes de empezar.
