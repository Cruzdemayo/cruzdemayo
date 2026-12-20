# Mapa completo - CRUZ DE MAYO ERP + Web publica + CARGO

Fecha: 2026-12-20
Base publicada en un solo servidor Node: `http://127.0.0.1:4000` (produccion: dominio de la empresa).

## 1. Rutas de publicacion

| URL | Contenido | Origen |
|---|---|---|
| `/` | Redireccion 302 a `/interprogrest/` | `server/src/app.ts` |
| `/interprogrest/` | Web publica principal (diseno `index` de `cruz-de-mayo`) | `web/public-site/` |
| `/interprogrest/erp/` | ERP administrativo (React + Vite) | build `web/dist/` |
| `/interprogrest/api/...` | API REST del sistema completo | Express |
| `/api/...` | Alias de la API (compatibilidad y pruebas) | Express |
| `/health`, `/api/health` | Estado del servicio | Express |
| `/interprogrest/api/public/tickets/:code/print` | Boleto + pase de embarque imprimible (publico por codigo) | `services/ticketPrint.ts` |

El servidor busca `web/public-site` y `web/dist` automaticamente (o usa `WEB_ROOT`).

## 2. Web publica (`web/public-site`)

Fuente: `cruz-de-mayo/public` (se conserva la carpeta original como referencia; `admin.html`/`admin.js` ya no se usan porque el panel es el ERP).

| Pantalla / bloque | Datos | Endpoint |
|---|---|---|
| Carga inicial | Empresa, RUC, WhatsApp, ventas abiertas | `GET /public/config` |
| Normativa SUTRAN y MTC | Bloque `#normativa` en el index con logotipos MTC/SUTRAN, reglas clave y enlaces; pagina completa en `/interprogrest/normativa.html` (solo lectura) | Estatico (`web/public-site/normativa.html`) |
| Selectores origen/destino y tarjetas de rutas | Destinos y rutas activas reales (sin codigo fijo) | `GET /public/routes` |
| Buscador de salidas por fecha/tramo | Viajes programados, tarifa del tramo, asientos libres, estado de embarque | `GET /public/departures` |
| Tablero "Salidas y embarques en tiempo real" | Salidas del dia, vendidos, abordados, reservas, asientos libres; refresco cada 10 s | `GET /public/live` |
| Selector de asientos 3D (`SeatPicker3D` + `assets/seat3d/seat3d.js`) | Bus 3D con placa/marca reales, pestanas por piso, mapa 2D del piso (numeros reales, ocupados, bloqueados, seleccionados), leyenda, resumen y total; refresco de ocupacion cada 8 s; respaldo 2D sin WebGL | `GET /public/trips/:id/seats` |
| Registro / login de pasajero (usuario o correo) | Cuenta rol `PASAJERO` con JWT | `POST /public/auth/register`, `POST /public/auth/login` |
| Reserva web (sin pago en linea) | Venta `RESERVADO`, boletos `RESERVADO`, bloqueo real de asientos | `POST /public/reservations` |
| Mi cuenta | Reservas, boletos, consultas de tours, reclamos, incidentes | `GET /public/account` |
| Impresion de constancia/boleto/pase de embarque | Estado real del boleto y del embarque | `GET /public/tickets/:code`, `GET /public/tickets/:code/print` |
| Tours internacionales | Solicitud guardada en base y visible en el ERP | `POST /public/tour-inquiries` |
| Libro de Reclamaciones | Hoja correlativa anual en base | `POST /public/complaints` |
| Reportar incidente | Reporte en base | `POST /public/incidents` |
| Asistente "razonamiento hibrido" | Reglas de intencion + consultas en vivo a la base (rutas, salidas, tarifas, asientos, estado de boleto, embarques); sin modelo externo inventado | `POST /public/assistant` |

Enlaces: el acceso al administrador no es visible en la web publica; se ingresa directo por `/interprogrest/erp/`. WhatsApp y mapa de Plaza Norte conservan los datos de la web original.

## 3. ERP administrativo (`web/src`)

Tres centrales sobre la misma base y el mismo API. Menu segun rol:

| Pantalla | Ruta | Roles | Funcion |
|---|---|---|---|
| Login | (sin sesion) | - | `POST /auth/login` con usuario o correo (JWT 12 h); administrador unico `chipanalimanorte` |
| Panel general | `/` | Todos | Contadores del dia (hora Peru) |
| Destinos y terminales | `/destinos` | GERENCIA, DESPACHO_GPS | Alta/edicion/activar/desactivar destinos y terminales |
| Rutas y escalas | `/rutas` | GERENCIA, DESPACHO_GPS | Ruta IDA/REGRESO con escalas, ETA/ETD, permanencia, venta desde/hacia, tarifa acumulada |
| Programacion de viajes | `/viajes` | Todos | Diaria/semanal/mensual, flota con **programacion de asientos** (plantillas / a medida, bloqueados, edicion por vehiculo), conductores, asignacion, documentos, cierre |
| Salidas y embarques en vivo | `/embarques` | GERENCIA, BOLETERIA, DESPACHO_GPS | Manifiesto de embarque en tiempo real (refresco 6 s), abordar/deshacer por codigo, abrir embarque, iniciar ruta, cerrar viaje, imprimir |
| Boleteria y venta | `/boleteria` | GERENCIA, BOLETERIA, CAJA | Venta presencial por tramos con **selector de asientos 3D** por pisos, pago y boletos imprimibles |
| Reservas web | `/reservas-web` | GERENCIA, BOLETERIA, CAJA | Confirmar pago de reservas web (crea pago, boletos `CONFIRMADO`), cancelar y liberar asientos, imprimir |
| Caja y ventas | `/caja` | GERENCIA, BOLETERIA, CAJA | Resumen por medio de pago, ventas del dia, anulacion (GERENCIA) |
| Atencion al pasajero | `/atencion` | GERENCIA, BOLETERIA | Pausar/reanudar ventas web (GERENCIA), Libro de Reclamaciones, incidentes, consultas de tours |
| Centro de Control SUTRAN | `/control` | GERENCIA, DESPACHO_GPS | GPS, tramas, aceptadas/rechazadas/reintentos, alertas, logs |
| Normativa SUTRAN y MTC | `/normativa` | Todos | Documentacion legal (Ley 27181, RNAT, RNTT, HRE, manifiesto, GPS, derechos del pasajero, checklist) con logotipos MTC/SUTRAN y enlaces oficiales |
| CRUZ DE MAYO CARGO | `/carga` | Todos | Encomiendas: registro, transito, entrega, cancelacion |

## 4. Modelo de datos (`server/prisma/schema.prisma`)

| Tabla | Uso principal |
|---|---|
| `User` | Personal (roles GERENCIA, BOLETERIA, CAJA, DESPACHO_GPS) y pasajeros web (`PASAJERO`, con `username`, `documentNumber`, `phone`) |
| `Terminal`, `Destination` | Catalogo dinamico de terminales y destinos |
| `Vehicle`, `Driver` | Flota (capacidad, programa de asientos `seatLayout`, GPS) y conductores |
| `Route`, `RouteStop` | Rutas IDA/REGRESO y escalas comerciales |
| `Trip` | Viajes programados, vehiculo, conductores, estado (`PROGRAMADO`, `ABORDANDO`, `EN_RUTA`, `FINALIZADO`, `CANCELADO`) |
| `Sale`, `Ticket`, `Payment` | Ventas de taquilla y web (`channel` TAQUILLA/WEB), boletos (`RESERVADO`, `CONFIRMADO`, `ANULADO`), embarque (`boardedAt`, `boardedBy`), pagos |
| `Manifest`, `HreDocument` | Manifiesto y Hoja de Ruta Electronica (GENERADO/ENVIADO/ACEPTADO/OBSERVADO/RECHAZADO) |
| `GpsFrame`, `IntegrationLog` | Cola GPS/SUTRAN, reintentos, trazabilidad y logs MTC/SUTRAN |
| `Shipment` | CRUZ DE MAYO CARGO |
| `Setting` | Configuracion operativa (`salesOpen`) |
| `Complaint`, `Incident`, `TourInquiry` | Libro de Reclamaciones, incidentes y consultas de tours |
| `AuditLog` | Auditoria de todas las operaciones (login, ventas, reservas web, confirmaciones, embarques, cierres, envios) |

### Programa de asientos (`Vehicle.seatLayout`)

Formato persistido en JSON:

```json
{ "decks": [
  { "name": "Piso 1", "rows": 3, "cols": 4, "rear": 0 },
  { "name": "Piso 2", "rows": 12, "cols": 4, "rear": 3 }
], "disabled": [4] }
```

- Asientos por piso = `rows * cols + rear`. La suma de los pisos debe ser igual a `capacity` (se valida al crear/editar el vehiculo; 400 si no coincide).
- Numeracion correlativa: el Piso 1 empieza en 1 y el Piso 2 continua con el siguiente numero.
- Pasillo: `aisleAfter` por defecto `floor(cols / 2)` (4 columnas = 2+2, 3 = 2+1, 2 = 1+1).
- Formatos legados siguen validos: `{ "rows": 10, "cols": 4, "disabled": [40] }` y `[40]`.
- `parseLayout` devuelve `layout.decks[]` con `startNumber`, `seatCount`, `rows`, `cols`, `aisleAfter` y `rear`. Los endpoints de asientos publico y ERP entregan este `layout.decks` junto con `disabled`, `occupied`, `fare`, `plate`, `brand`, `model`, `type`, `capacity`.

## 5. API (montada en `/api` y `/interprogrest/api`)

### Publicos (sin token de personal)
- `GET /public/config`, `GET /public/routes`, `GET /public/departures`, `GET /public/live`
- `GET /public/trips/:id/seats`
- `POST /public/auth/register`, `POST /public/auth/login`, `POST /public/auth/logout`
- `GET /public/me`, `GET /public/account` (token PASAJERO)
- `POST /public/reservations` (token PASAJERO)
- `GET /public/tickets/:code`, `GET /public/tickets/:code/print`
- `POST /public/complaints`, `POST /public/incidents`, `POST /public/tour-inquiries` (token PASAJERO)
- `POST /public/assistant`
- `POST /gps/ingest` (cabecera `x-api-key`)

### Personal (Bearer JWT)
- Auth/usuarios: `POST /auth/login`, `GET /auth/me`, `GET/POST/PATCH /users`, `GET /audit`
- Destinos: `GET/POST/PATCH /terminals`, `GET/POST/PATCH /destinations`
- Flota: `GET/POST/PATCH /vehicles`, `GET/POST/PATCH /drivers`
- Rutas: `GET /routes`, `GET /routes/:id`, `POST /routes`, `PATCH /routes/:id`
- Viajes: `GET /trips`, `GET /trips/:id`, `POST /trips`, `POST /trips/schedule`, `PATCH /trips/:id`, `POST /trips/:id/close`, `GET /trips/:id/seats`, `GET /trips/:id/boarding`
- Boleteria: `POST /sales`, `GET /sales?date=&tripId=&status=&channel=`, `GET /sales/:id`, `POST /sales/:id/void`, `POST /sales/:id/confirm`, `POST /sales/:id/cancel`, `POST /tickets/:code/board`, `POST /tickets/:code/unboard`, `GET /tickets/:code/print`, `GET /cash/summary`
- Documentos: `POST /trips/:id/manifest`, `GET /manifests`, `GET /manifests/:id`, `POST /manifests/:id/send`, `POST /trips/:id/hre`, `GET /hre`, `GET /hre/:id`, `POST /hre/:id/send`, `GET /hre/:id/print`
- SUTRAN: `GET /sutran/control`, `POST /sutran/process`, `GET /sutran/frames`, `POST /sutran/frames/:id/retry`, `GET /sutran/logs`
- Configuracion/atencion: `GET /settings`, `PATCH /settings` (GERENCIA), `GET/PATCH /complaints`, `GET/PATCH /incidents`, `GET/PATCH /tour-inquiries`
- Cargo: `GET/POST /shipments`, `PATCH /shipments/:id`
- Panel: `GET /dashboard`

## 6. Flujo en tiempo real (reserva -> pago -> embarque -> tablero)

1. Pasajero busca salida (`/public/departures`) y elige asiento en el mapa real (`/public/trips/:id/seats`).
2. Reserva web (`POST /public/reservations`): se crea `Sale RESERVADO` + `Ticket RESERVADO` en transaccion; el asiento queda bloqueado para tramos superpuestos (mismo criterio que taquilla).
3. El tablero publico y el mapa reflejan el asiento ocupado y la reserva por pagar.
4. En agencia, el ERP confirma el pago (`POST /sales/:id/confirm`): crea `Payment`, pasa venta a `PAGADO` y boletos a `CONFIRMADO`. El boleto impreso cambia de "RESERVA - PENDIENTE DE PAGO" a "BOLETO DE VIAJE - VALIDO".
5. Despacho/Boleteria registra el embarque (`POST /tickets/:code/board`): guarda `boardedAt`/`boardedBy`; si el viaje estaba `PROGRAMADO`, pasa a `ABORDANDO`. Se puede deshacer con `POST /tickets/:code/unboard`.
6. El tablero `/public/live` y la pantalla `/embarques` del ERP muestran vendidos, abordados, pendientes y asientos libres en tiempo real (consulta directa a la base, sin datos simulados).
7. El boleto impreso y el asistente consultan el estado real (`ABORDADO`, `PENDIENTE DE ABORDAR`, etc.).

## 7. Impresion

- Boleto + pase de embarque: `GET /api/tickets/:code/print` (personal) y `GET /api/public/tickets/:code/print` (publico por codigo) usan la misma plantilla `server/src/services/ticketPrint.ts`: razon social, RUC, codigo, pasajero, DNI, ruta, viaje, salida (hora Peru), vehiculo, asiento, tarifa, pago, venta y estado de embarque, con boton "Imprimir boleto" (`window.print()`).
- Constancia de reserva provisional: mismo documento con etiqueta `RESERVA - PENDIENTE DE PAGO` y aviso "NO ABORDABLE HASTA CONFIRMAR PAGO".
- Hoja de Ruta Electronica: `GET /api/hre/:id/print`.
- Prueba realizada: generacion HTML verificada por pruebas automatizadas y en navegador (captura de la plantilla imprimible). No se probo impresora fisica.

## 8. Pruebas

| Comando | Cobertura | Resultado |
|---|---|---|
| `cd server && npx vitest run` | 6 archivos: flujo 17 pasos (10), web publica/ERP (8), asientos 3D/2 pisos (5), administrador unico (3), concurrencia (2), SUTRAN/MTC unitario (6) | 34/34 aprobadas |
| `cd server && npm run prueba:red` | Servidor de produccion local con build de `web/dist`, `web/public-site` y `assets/seat3d`: publicacion, admin oculto, normativa y logotipos, visor 3D, programacion de asientos, datos, reserva, impresion, embarque, tablero, asistente, reclamos; administrador unico y pausa/reanudacion de ventas | 49/49 comprobaciones aprobadas |
| `cd server && npx tsc --noEmit -p tsconfig.json` | Tipado backend | OK |
| `cd web && npm run build` | Tipado y build ERP (`base /interprogrest/erp/`) | OK |
| Navegador local | Web publica: rutas dinamicas, buscador, selector 3D por pisos (63 y 43 asientos), reserva de dos asientos, refresco en vivo de asientos ocupados, idiomas ES/EN; ERP: programacion de asientos (alta y edicion de vehiculo), selector 3D en boleteria con venta de pasajes, embarques, reservas web, atencion; boleto imprimible | Verificado |

## 9. Errores corregidos en esta integracion

1. `GET /interprogrest/` devolvia 302 porque la ruta de redireccion coincidia con la barra final; corregida con regex exacta.
2. `/interprogrest/api/health` respondia 401 al caer en routers con autenticacion; health e integraciones ahora se registran tambien dentro del router de API.
3. En la web publica, el login fallaba con "Cannot read properties of null (reading 'reset')" porque `e.currentTarget` se leia despues de `await`; se captura el formulario antes de la peticion (igual en el formulario de incidentes).
4. La ocupacion de asientos solo contaba boletos `CONFIRMADO`; ahora bloquea tambien reservas web `RESERVADO` (mismo control en venta presencial, reserva web y concurrencia).
5. Los asientos se liberan al cancelar reservas web o anular ventas (`ANULADO` deja de bloquear).
6. Se eliminaron rutas fijas Lima-Chiclayo del codigo de la web: origen, destino, tarjetas y precios salen de la base.
7. Error tipografico `state.desborde` en `flows.test.ts` corregido.
8. `audit()` acepta usuario nulo (acciones publicas como reclamos o registro web) y rol PASAJERO.
9. El traductor `i18n.js` revertia los textos dinamicos (contadores, resumen y total del selector 3D) a su primer valor porque el `MutationObserver` restauraba el texto original; ahora detecta cambios externos y actualiza la fuente, y no traduce los nodos marcados `data-no-i18n`. Con esto los contadores en vivo y el selector 3D actualizan su texto.
10. El paquete 3D para la web publica fallaba con `process is not defined`; se define `process.env.NODE_ENV = production` en `vite.seat3d.config.ts`.
11. Si el navegador no tiene WebGL o falla el canvas, el selector 3D muestra un respaldo y conserva el mapa de asientos por pisos (ademas del respaldo 2D completo si el script no carga).

## 10. Pendientes externos (no verificables aqui)

- Credenciales/URLs oficiales de SUTRAN GPS y MTC (HRE/manifiesto); el codigo ya las toma de entorno y no marca aceptaciones sin confirmacion explicita.
- Dominio/subdominio publico y DNS (`/interprogrest` funciona en el servidor; para un subdominio real configurar proxy/DNS de la empresa).
- SQL Server real y respaldos programados (el esquema y CI estan listos; ver README).
- Repositorio GitHub y secretos de CI/CD; despliegue en Vercel (frontend) y backend persistente.
- Impresora fisica / driver de impresion y pruebas de carga con dispositivos GPS reales.
