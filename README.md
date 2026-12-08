# ARIKARA BEATS

MVP de tienda propia para beats, licencias y servicios premium.

## Pedidos por transferencia bancaria

El carrito registra solicitudes en EUR mediante correo. El backend
valida disponibilidad, precios y descuentos. Basic y Premium pasan por el
carrito. Exclusive se gestiona por contacto directo.

Primero Resend acepta el aviso interno a `arikarabeats@gmail.com`. Después
se envían las instrucciones al cliente y se muestran en pantalla. El
justificante se puede enviar respondiendo al correo. El equipo concilia la
referencia y el importe en Revolut y entrega el material desde su correo.
El historial de transferencias se gestiona en Gmail y Revolut. Las referencias
nuevas tienen el formato `ARK-T-…` y los reintentos de la misma solicitud
reutilizan la referencia. Resend deduplica cada aviso durante 24 horas.

## Activación en Render y Cloudflare Pages

1. Conserva el despliegue actual como punto de restauración. El checkout
   nuevo no usa el archivo de pedidos y es compatible con Render Free.
2. Configura `BANK_TRANSFER_BENEFICIARY`, `BANK_TRANSFER_IBAN` y, si
   corresponde, `BANK_TRANSFER_BIC` en Render. Comprueba que existen
   `RESEND_API_KEY` y un remitente `EMAIL_FROM` verificado.
3. Publica el backend en Render y la carpeta `frontend` en Cloudflare Pages con
   `npm run build`. Activa ambos en la misma ventana para coordinar el cambio
   de contrato de `POST /api/checkout`. El dominio de producción ya figura en
   la lista de CORS. Las vistas previas en otros dominios requieren
   `CORS_ALLOWED_ORIGINS`.
4. Comprueba que una solicitud controlada llega a ambos buzones y que la
   referencia coincide con la que muestra el carrito. Si reviertes, sigue
   gestionando las solicitudes ya registradas desde Gmail.

Stripe conserva el webhook firmado y el retorno de las sesiones históricas.
Mantén la configuración de Stripe en Render y opera la disputa desde Stripe.

## Pruebas

`npm run build` regenera las páginas y `npm test` valida el frontend, descargas
gratuitas y checkout por transferencia con Resend simulado.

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

Las descargas gratuitas y los nuevos pedidos por transferencia no requieren
disco persistente. El flujo histórico de Stripe conserva su archivo local y
sus mecanismos de consulta y reconciliación.

El límite antiabuso se mantiene solo en memoria y conserva hashes efímeros de IP/email durante un máximo de 15 minutos; no se persiste IP ni user agent. Define en el aviso de privacidad validado el plazo de conservación de los eventos y del consentimiento antes de activar la función.

## Notas importantes

- `exclusive` sigue fuera del checkout y se gestiona por contacto.
- Los servicios premium no entran en carrito ni checkout.
- Si un beat pasa a `status: "sold"`, seguirá visible pero no será comprable.
- La entrega del material se hace manualmente por email.
