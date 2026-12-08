# ARIKARA BEATS

MVP de tienda propia para beats, licencias y servicios premium.

## Pedidos por transferencia bancaria

El carrito registra pedidos en EUR como `pending_bank_transfer`. El backend
valida disponibilidad, precios y descuentos. Basic y Premium pasan por el
carrito. Exclusive se gestiona por contacto directo.

Al registrar el pedido se muestran los datos bancarios y se envían dos avisos
por Resend. El cliente puede responder con el justificante a
`arikarabeats@gmail.com`. Una vez visto el abono en Revolut, el equipo lo
confirma en `/pedidos-admin.html`, envía manualmente el material y la licencia,
y registra la entrega. El panel también permite cancelar pedidos pendientes
y consultar el historial. La API requiere `ORDERS_API_KEY` en la cabecera
`x-orders-key`. El panel mantiene la clave solo en memoria.

## Activación en Render y Cloudflare Pages

1. Antes de desplegar, guarda una copia del `orders.json` de producción y
   registra el último número ARK emitido, incluidos los pedidos históricos que
   solo figuren en Stripe. Conserva el release actual como punto de restauración.
2. Usa una instancia de Render con disco persistente. Copia al disco el
   `orders.json` existente y configura `ORDERS_DATA_DIR` con su directorio
   absoluto. La ruta debe pertenecer al disco montado. El checkout comprueba
   que la variable existe en Render. Verifica el montaje y la persistencia tras
   reiniciar. Este almacenamiento usa una sola instancia de escritura.
3. Configura `BANK_TRANSFER_BENEFICIARY`, `BANK_TRANSFER_IBAN`,
   `BANK_TRANSFER_BIC` y `BANK_TRANSFER_ORDER_FLOOR` en el backend. El último
   es el mayor número ARK ya emitido, sin el prefijo. Comprueba también
   `ORDERS_API_KEY`, `RESEND_API_KEY` y `EMAIL_FROM`.
4. Publica el backend en Render y la carpeta `frontend` en Cloudflare Pages con
   `npm run build`. Activa ambos en la misma ventana para coordinar el cambio
   de contrato de `POST /api/checkout`. El dominio de producción ya figura en
   la lista de CORS. Las vistas previas en otros dominios requieren
   `CORS_ALLOWED_ORIGINS`.
5. Si reviertes, conserva el disco y los pedidos por transferencia ya
   registrados, y gestiónalos manualmente hasta restablecer el nuevo panel.

Stripe conserva el webhook firmado y el retorno de las sesiones históricas.
Mantén la configuración de Stripe en Render y opera la disputa desde Stripe.

## Pruebas

`npm run build` regenera las páginas y `npm test` valida el frontend, descargas
gratuitas y checkout por transferencia con un archivo temporal y Resend simulado.

## Fuente canónica del catálogo

El backend valida catálogo, licencias, precios y disponibilidad leyendo la fuente real del frontend:

- `/Users/abercipadro/ARIKARABEATS-WEB/frontend/data.js`

Así no se confía nunca en el precio enviado por el navegador.

## Descargas gratuitas con tag

La descarga gratuita utiliza exclusivamente un clip MP3 con tag de un máximo de 30 segundos. El preview del reproductor se conserva completo y nunca se entrega desde este flujo. Solo se permite para beats con `status: "available"`, `freeDownloadUrl` apuntando a un MP3 dedicado dentro de `./assets/audio/` y sin `freeDownload: false`. Para desactivar un beat concreto añade `freeDownload: false`.

Al añadir o actualizar un beat, define `freeDownloadUrl` como `./assets/audio/<slug>-free-download.mp3` y ejecuta `npm run free-download:clips`. El script crea el clip desde el inicio del preview sin recodificarlo, conservando el tag de audio original y sin superar 30 segundos. Un beat sin su clip dedicado queda bloqueado para descarga gratuita por seguridad.

La API nunca acepta una ruta del navegador. Resuelve el beat desde `frontend/data.js`, valida su disponibilidad y sirve exclusivamente el clip MP3 dedicado bajo `frontend/assets/audio/` mediante una URL temporal firmada.

Las descargas gratuitas no escriben datos en `server/data` ni en ningún JSON. El aviso interno a `arikarabeats@gmail.com`, enviado mediante el transporte Resend ya existente, es el registro del lead. La autorización temporal solo se devuelve tras confirmar ese envío. No se envía ningún correo al usuario: el navegador descarga directamente el MP3 con tag.

`FREE_DOWNLOADS_TOKEN_SECRET` es opcional pero recomendable en Render: define un secreto aleatorio largo para que los enlaces temporales de descarga sigan siendo válidos tras un reinicio del servicio. Se configura solo en el backend.

La descarga gratuita no requiere disco persistente. Los pedidos usan
`orders.json` dentro de `ORDERS_DATA_DIR` en producción. Verifica que esa ruta
está en el disco persistente de Render para conservar pedidos, datos del
cliente, artículos, estados, referencias de Stripe y marcas de notificación.

El límite antiabuso se mantiene solo en memoria y conserva hashes efímeros de IP/email durante un máximo de 15 minutos; no se persiste IP ni user agent. Define en el aviso de privacidad validado el plazo de conservación de los eventos y del consentimiento antes de activar la función.

## Notas importantes

- `exclusive` sigue fuera del checkout y se gestiona por contacto.
- Los servicios premium no entran en carrito ni checkout.
- Si un beat pasa a `status: "sold"`, seguirá visible pero no será comprable.
- La entrega del material se hace manualmente por email.
