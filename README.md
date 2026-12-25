# Camping: tarjeta virtual de acceso (Cloudflare Workers + D1, plan gratuito)

## Publicar (una sola vez), desde esta carpeta
1. `npx wrangler login`
2. `npx wrangler d1 create camping` y pegá el `database_id` en `wrangler.jsonc`.
3. `npx wrangler d1 execute camping --remote --file=schema.sql`
4. `npx wrangler deploy`
5. `npx wrangler secret put CODIGO_DELEGADO` (largo y solo para el delegado)
6. `npx wrangler secret put CODIGO_PORTERIA` (otro distinto, para quien controla la entrada)

Si ya habías publicado una versión anterior, antes de `deploy` corré una sola vez:
`npx wrangler d1 execute camping --remote --file=actualizar.sql`

## Cobros
- Al aprobar, el delegado elige la categoría. Los precios del volante ya vienen cargados y se cambian en «Precios».
- El grupo familiar paga como el afiliado; menores de 6 gratis; de 6 a 12, precio de menor.
- Cada integrante que entra (afiliado o familiar) puede traer hasta 2 invitados.
- El grupo familiar puede entrar sin el afiliado, mostrando su tarjeta: se desmarca «Vino el afiliado».
- Portería marca quiénes entran, la app calcula y se anota efectivo o transferencia.
- «Caja» muestra el total del día; un cobro equivocado lo anula el delegado.

## Ajustes del delegado
Precios, invitados (precio, máximo, por familia o por persona, qué chicos suman), si la familia entra sin el afiliado o paga precio general, si los menores de 6 pagan, y la tarifa de los lunes.
Portería toma los cambios cuando abre la app con señal.

## Uso
- Cada persona abre la dirección, toca «Registrarme» y queda pendiente.
- El delegado entra con «Delegado o portería», activa los avisos y aprueba.
- Con la aprobación aparece el QR en la tarjeta. Vence a los 5 minutos y se genera otro desde la misma tarjeta.
- En la entrada se entra como «Portería», se escanea, se mira la foto y se registra el ingreso.

La tarjeta y la portería funcionan sin señal.
El celular de portería tiene que abrir la app y entrar **con señal** antes, para bajar la lista (abajo dice de cuándo es).
Sin señal no se enteran las bajas ni las altas posteriores a esa lista. Los ingresos se mandan solos cuando vuelve la conexión, con la app abierta.
La foto es opcional: si alguien no la cargó, portería tiene que pedir el DNI.
La app guarda DNI y fotos (también de menores del grupo familiar, solo nombre y DNI): no compartas los códigos.
