# API - CRUZ DE MAYO ERP

Base: `http://127.0.0.1:4000/interprogrest/api` (alias de compatibilidad: `http://127.0.0.1:4000/api`; produccion: `VITE_API_URL`).
Autenticacion de personal: `Authorization: Bearer <token>` salvo donde se indica.
Autenticacion de pasajeros (web publica): `Authorization: Bearer <token>` con rol `PASAJERO`.
Errores: `{ "error": "mensaje", "code": "opcional" }` con estado HTTP 400/401/403/404/409/422/423/503.

## Roles

| Rol | Central | Permisos principales |
|---|---|---|
| GERENCIA | Gerencia y Administracion | Todo. Destinos, terminales, rutas, usuarios, anulaciones, configuracion de ventas, atencion, auditoria |
| BOLETERIA | Recepcion y Boleteria | Consulta, venta, reservas web, embarques, atencion, Cargo |
| CAJA | Caja | Venta, reservas web, resumen de caja, Cargo |
| DESPACHO_GPS | Despacho, Flota y GPS | Flota, conductores, programacion, embarques, manifiestos, HRE, Centro SUTRAN, Cargo |
| PASAJERO | Web publica | Su cuenta, reservas web, consultas, reclamos e incidentes |

## Publicos (sin token de personal)

- `GET /health`, `GET /api/health` -> estado del servicio.
- `GET /integrations/status` -> si cada integracion tiene credenciales configuradas.
- `GET /public/config` -> empresa (RUC 20516884577), WhatsApp, `salesOpen`, ruta del ERP.
- `GET /public/routes` -> destinos y rutas activas con escalas, tarifas y duracion.
- `GET /public/departures?date=YYYY-MM-DD&originId=&destinationId=` -> salidas vendibles del tramo/fecha: tarifa, asientos libres, vendidos, reservados, abordados, estado de embarque (`PROGRAMADO`, `EMBARQUE_ABIERTO`, `ABORDANDO`, `EN_RUTA`, `FINALIZADO`, `CANCELADO`, `RETRASADO`).
- `GET /public/live?date=YYYY-MM-DD` -> tablero en vivo del dia: resumen (salidas, embarque, en ruta, vendidos, abordados, reservas por pagar, asientos libres) y detalle por salida.
- `GET /public/trips/:id/seats?originStopId=&destinationStopId=` -> mapa de asientos publico (capacidad, `layout` con `decks[]` y `disabled`, `occupied`, placa, marca, modelo, tipo, tarifa y `salesOpen`). Cada piso trae `name`, `rows`, `cols`, `aisleAfter`, `rear`, `startNumber`, `seatCount`. Lo usa el selector 3D de la web y el del ERP (`GET /trips/:id/seats`).
- `POST /public/auth/register` `{ firstName, lastName, username, documentNumber, phone, email, password, privacyConsent:true }` -> `{ token, user }` (rol PASAJERO).
- `POST /public/auth/login` `{ login, password }` (usuario o correo) -> `{ token, user }`.
- `POST /public/auth/logout` -> `{ ok:true }` (el cliente descarta el token).
- `GET /public/me` (token PASAJERO) -> perfil.
- `GET /public/account` (token PASAJERO) -> reservas/ventas con boletos, pagos, viaje; consultas de tours, reclamos e incidentes propios.
- `POST /public/reservations` (token PASAJERO)
  ```json
  {
    "tripId": 1, "originStopId": 1, "destinationStopId": 3,
    "phone": "+51 999888777", "agency": "Gran Terminal Terrestre Plaza Norte",
    "items": [{ "seatNumber": 10, "passengerName": "Ana Perez", "passengerDoc": "12345678" }]
  }
  ```
  Crea venta y boletos `RESERVADO` (canal `WEB`) en transaccion; 409 si el asiento esta ocupado por boleto pagado o reserva en tramo superpuesto; 423 si las ventas estan pausadas.
- `GET /public/tickets/:code` -> estado publico del boleto (pagado, abordado, asiento, ruta, salida).
- `GET /public/tickets/:code/print` -> HTML imprimible del boleto + pase de embarque.
- `POST /public/complaints` -> Libro de Reclamaciones (codigo `LR-...`, correlativo anual).
- `POST /public/incidents` -> reporte de incidente (codigo `IN-...`).
- `POST /public/tour-inquiries` (token PASAJERO) -> consulta de tours (codigo `TR-...`).
- `POST /public/assistant` `{ message }` -> `{ answer, intent, reasoning: { mode: "HIBRIDO", rules, liveData }, sources, whatsapp }`.
- `POST /gps/ingest` (cabecera `x-api-key: INGEST_API_KEY`)
  `{ plate, deviceId?, lat, lng, speedKmh, direction?, event?: "ER"|"PA"|"BP"|"EX", deviceTime: "yyyy-mm-dd hh:mm:ss" (hora Peru) }`
  -> `201 { duplicate:false, id, status:"PENDIENTE" }` o `{ duplicate:true, id, status }`. 422 placa desconocida/inactiva, dispositivo que no corresponde o fecha adelantada > 5 min.

## Autenticacion y usuarios (personal)

- `POST /auth/login` `{ login | username | email, password }` (usuario o correo, sin distinguir mayusculas; error 401 "Usuario o clave incorrectos") -> `{ token, user }`. Cada peticion autenticada valida que la cuenta siga activa en la base.
- `GET /auth/me`
- `GET /users` (GERENCIA), `POST /users` (GERENCIA) `{ email, name, password, role, username? }`, `PATCH /users/:id` (GERENCIA) `{ name?, role?, active?, password?, username? }`. `username` es unico (409 si se repite) y se acepta como identificador de login.
- `GET /audit?entity=&limit=` (GERENCIA, DESPACHO_GPS)

## Destinos y terminales

- `GET /terminals`, `POST /terminals`, `PATCH /terminals/:id` (GERENCIA) `{ code, name, city, address?, active? }`
- `GET /destinations` (activos) `?all=1` incluye inactivos (GERENCIA)
- `POST /destinations` (GERENCIA) `{ code, city, department, province, district, terminalAddress?, terminalId?, lat?, lng?, notes?, active? }`
- `PATCH /destinations/:id` (GERENCIA) mismos campos, `active:false` desactiva.

## Flota y conductores

`seatLayout` (JSON en texto) define el programa de asientos del vehiculo:

```json
{ "decks": [
  { "name": "Piso 1", "rows": 3, "cols": 4, "rear": 0 },
  { "name": "Piso 2", "rows": 12, "cols": 4, "rear": 3 }
], "disabled": [4] }
```

- Asientos por piso = `rows * cols + rear`; la suma debe ser igual a `capacity` (400 si no coincide).
- Hasta 2 pisos; `rows` 1..20, `cols` 1..5, `rear` 0..cols; `aisleAfter` opcional (por defecto `floor(cols/2)`: 4 columnas = 2+2, 3 = 2+1, 2 = 1+1).
- `disabled` son numeros de asiento (1..capacity). Tambien se aceptan formatos de un piso: `{ "rows", "cols", "disabled" }` o `[disabled]`.
- Numeracion correlativa: el Piso 1 empieza en 1 y el Piso 2 continua.

- `GET /vehicles`, `POST /vehicles` (GERENCIA, DESPACHO_GPS) `{ plate, type?, brand?, model?, capacity, seatLayout?, gpsDeviceId?, active? }`
- `PATCH /vehicles/:id` (valida la coherencia entre capacidad y programa de asientos; usar `seatLayout: null` para volver a un piso simple)
- `GET /drivers`, `POST /drivers` `{ dni, name, licenseNumber?, licenseExpiresAt?, phone?, active? }`, `PATCH /drivers/:id`

`seatLayout` es JSON: `{"rows":10,"cols":4,"disabled":[40]}`.

## Rutas y escalas

- `GET /routes` (`?all=1` incluye inactivas), `GET /routes/:id`
- `POST /routes` (GERENCIA)
  ```json
  {
    "code": "LIM-AQP", "name": "Lima → Arequipa", "direction": "IDA",
    "originDestinationId": 1,
    "stops": [
      { "destinationId": 1, "etaMinutes": 0, "etdMinutes": 0, "dwellMinutes": 0, "allowsBoarding": true, "allowsAlighting": false, "fareFromOrigin": 0 },
      { "destinationId": 2, "etaMinutes": 180, "etdMinutes": 195, "dwellMinutes": 15, "allowsBoarding": true, "allowsAlighting": true, "fareFromOrigin": 45 }
    ],
    "createReturn": true, "returnCode": "AQP-LIM", "returnName": "Arequipa → Lima"
  }
  ```
  Con `createReturn` se crea la ruta de regreso con escalas invertidas, tarifas invertidas y `pairId`.
  La tarifa del tramo = `fareFromOrigin(destino) - fareFromOrigin(origen)`.
- `PATCH /routes/:id` (GERENCIA) `{ name?, active? }`

## Viajes

- `GET /trips?date=YYYY-MM-DD&routeId=&status=&direction=`
- `GET /trips/:id` (incluye boletos, ventas, manifiestos, HRE)
- `POST /trips` (GERENCIA, DESPACHO_GPS) `{ routeId, departureAt (ISO), vehicleId?, driverId?, secondDriverId?, notes? }`
- `POST /trips/schedule` (GERENCIA, DESPACHO_GPS)
  `{ routeId, departureTimes:["08:00"], startDate, endDate, recurrence:"DIARIO"|"SEMANAL"|"MENSUAL", daysOfWeek?, vehicleId?, driverId?, secondDriverId? }`
  Omite viajes ya existentes. Limite 186 dias.
- `PATCH /trips/:id` (GERENCIA, DESPACHO_GPS) `{ vehicleId?, driverId?, secondDriverId?, status?, disabledSeats?, notes? }`
- `POST /trips/:id/close` (GERENCIA, DESPACHO_GPS) -> FINALIZADO con resumen y auditoria.
- `GET /trips/:id/seats?originStopId=&destinationStopId=` -> capacidad, layout, asientos ocupados en el tramo (pagados y reservados) y tarifa.
- `GET /trips/:id/boarding` (GERENCIA, BOLETERIA, CAJA, DESPACHO_GPS) -> manifiesto de embarque con boletos, `boardedAt`, resumen (capacidad, vendidos, reservados, abordados, por abordar, por pagar).

## Boleteria, pagos, reservas web y embarque

- `POST /sales` (GERENCIA, BOLETERIA, CAJA)
  ```json
  {
    "tripId": 1, "buyerName": "Juan Perez", "buyerDoc": "12345678",
    "items": [{ "seatNumber": 12, "originStopId": 1, "destinationStopId": 3, "passengerName": "Juan Perez", "passengerDoc": "12345678" }],
    "payment": { "method": "EFECTIVO", "reference": null }
  }
  ```
  Metodos: EFECTIVO, TARJETA, YAPE, PLIN, TRANSFERENCIA.
  409 si el asiento esta ocupado en un tramo superpuesto (pagado o reservado); 400 si el asiento no existe, esta bloqueado o el tramo es invalido.
- `GET /sales?date=&tripId=&status=&channel=` (`channel=WEB|TAQUILLA`), `GET /sales/:id`
- `POST /sales/:id/confirm` (GERENCIA, BOLETERIA, CAJA) `{ method, reference? }` -> confirma pago de reserva web: crea pago, venta `PAGADO`, boletos `CONFIRMADO`.
- `POST /sales/:id/cancel` (GERENCIA, BOLETERIA, CAJA) -> cancela reserva `RESERVADO` y libera asientos.
- `POST /sales/:id/void` (GERENCIA) -> anula venta pagada.
- `GET /tickets/:code/print` -> HTML imprimible (boleto + pase de embarque).
- `POST /tickets/:code/board` (GERENCIA, BOLETERIA, DESPACHO_GPS) -> registra embarque; solo boletos `CONFIRMADO`; el viaje `PROGRAMADO` pasa a `ABORDANDO`.
- `POST /tickets/:code/unboard` (GERENCIA, BOLETERIA, DESPACHO_GPS) -> deshace el embarque si el viaje no esta finalizado.
- `GET /cash/summary?date=YYYY-MM-DD`

Estados de boleto: `RESERVADO` -> `CONFIRMADO` -> (abordado) / `ANULADO`. Estados de venta: `RESERVADO`, `PAGADO`, `ANULADO`.

## Manifiestos y Hoja de Ruta Electronica

- `POST /trips/:id/manifest` (GERENCIA, DESPACHO_GPS) -> Manifest `GENERADO`
- `GET /manifests?tripId=`, `GET /manifests/:id`
- `POST /manifests/:id/send` -> envia al servicio MTC configurado. Estados: GENERADO, ENVIADO, ACEPTADO, OBSERVADO, RECHAZADO. 503 si faltan `MTC_MANIFEST_API_URL` y `MTC_MANIFEST_TOKEN`.
- `POST /trips/:id/hre` (requiere vehiculo y al menos un conductor) -> HreDocument `GENERADO`
- `GET /hre?tripId=`, `GET /hre/:id`, `GET /hre/:id/print`
- `POST /hre/:id/send` -> estados GENERADO, ENVIADO, ACEPTADO, OBSERVADO, RECHAZADO. 503 si falta configuracion MTC.

## SUTRAN y Centro de Control

- `GET /sutran/control` (GERENCIA, DESPACHO_GPS): contadores, ultima confirmacion oficial, vehiculos y estado GPS, viajes activos, alertas, estado de servicios y ultimas operaciones.
- `POST /sutran/process` (GERENCIA, DESPACHO_GPS): procesa la cola de tramas pendientes y reintentos vencidos.
- `GET /sutran/frames?status=&plate=&limit=` (GERENCIA, DESPACHO_GPS)
- `POST /sutran/frames/:id/retry` (GERENCIA, DESPACHO_GPS): devuelve una trama RECHAZADA a la cola.
- `GET /sutran/logs?limit=` (GERENCIA, DESPACHO_GPS): historial de comunicaciones con solicitud, respuesta y estado.

Estados de trama: PENDIENTE -> ACEPTADA | RECHAZADA | ERROR_ENVIO (reintento con backoff hasta `SUTRAN_GPS_MAX_ATTEMPTS`).

## Atencion al pasajero y configuracion

- `GET /settings` (personal) -> `{ salesOpen }`; `PATCH /settings` (GERENCIA) `{ salesOpen: boolean }` pausa/reanuda ventas web.
- `GET /complaints`, `PATCH /complaints/:id` (GERENCIA, BOLETERIA) `{ status?, response? }`; estados `RECIBIDO`, `EN_REVISION`, `RESPUESTA_PREPARADA`, `RESPONDIDO`, `CERRADO`.
- `GET /incidents`, `PATCH /incidents/:id` (GERENCIA, BOLETERIA) `{ status?, notes? }`; estados `RECIBIDO`, `EN_REVISION`, `CERRADO`.
- `GET /tour-inquiries`, `PATCH /tour-inquiries/:id` (GERENCIA, BOLETERIA) `{ status }`; estados `PENDIENTE_CONTACTO`, `CONTACTADO`, `CERRADO`.

## CRUZ DE MAYO CARGO

- `GET /shipments?status=&tripId=`
- `POST /shipments` (GERENCIA, BOLETERIA, CAJA) `{ senderName, senderDoc?, receiverName, receiverDoc?, originDestinationId, destinationDestinationId, tripId?, vehicleId?, description, weightKg, declaredValue, freight }`
- `PATCH /shipments/:id` (GERENCIA, DESPACHO_GPS, BOLETERIA) `{ status: REGISTRADO|EN_TRANSITO|ENTREGADO|CANCELADO }`

## Panel

- `GET /dashboard` -> contadores del dia (hora Peru).
