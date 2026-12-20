# Informe de pruebas

Fecha: 2026-12-20
Entorno: Windows, Node v26.15.0, base de datos SQLite de prueba (`server/prisma/test.db`).
Comandos: `cd server && npm test` (Vitest, 6 archivos, 34 pruebas) y `cd server && npm run prueba:red` (49 comprobaciones HTTP contra el servidor de produccion local con el frontend compilado).

## Resultado general

```
✓ tests/flows.test.ts (10 tests)
✓ tests/public.test.ts (8 tests)
✓ tests/seat-layout.test.ts (5 tests)
✓ tests/auth-admin.test.ts (3 tests)
✓ tests/concurrency.test.ts (2 tests)
✓ tests/sutran-unit.test.ts (6 tests)
Test Files  6 passed (6)
Tests       34 passed (34)
```

Prueba de red (`npm run prueba:red`, servidor en puerto 4199 con base temporal borrada al final):

```
49/49 comprobaciones aprobadas
```

## Ronda actual: administrador unico, tema del ERP, acceso oculto y normativa

| Comprobacion | Resultado | Evidencia |
|---|---|---|
| Login del administrador unico | APROBADO | `auth-admin.test.ts`: entra con `login`, `email` o `username` (`chipanalimanorte`, sin distinguir mayusculas); clave mala o usuario desconocido -> 401; sin identificador -> 400 |
| Un administrador para todas las areas | APROBADO | El mismo token responde 200 en `/users`, `/audit`, `/destinations`, `/terminals`, `/vehicles`, `/drivers`, `/routes`, `/trips`, `/manifests`, `/hre`, `/sales`, `/cash/summary`, `/dashboard`, `/shipments`, `/settings`, `/complaints`, `/incidents`, `/tour-inquiries`, `/sutran/control`, `/sutran/frames`, `/sutran/logs` e `/integrations/status` |
| Gestion del servicio web | APROBADO | El administrador pausa ventas web (`salesOpen:false`), `/public/config` lo refleja y luego reanuda (`salesOpen:true`) |
| Cuentas de personal y baja inmediata | APROBADO | `POST /users` con `username` crea la cuenta, duplicado -> 409; al desactivarla el login y el token vigente reciben 401 (validacion en base en cada peticion) |
| Seed y base local | APROBADO | `dev.db` quedo solo con `chipanalimanorte` (GERENCIA, activo); el login antiguo `gerencia@cruzademayo.pe` devuelve 401 |
| Tema del ERP con paleta del index | APROBADO | `styles.css` con navy `#092a48`, teal `#149c98`, dorado `#d9a94a`, papel `#f8f7f3`; login, barra lateral, botones, estadisticas y tarjetas verificados en navegador; rojo solo para errores |
| Mensaje de clave incorrecta | APROBADO | Navegador: con clave mala muestra "Usuario o clave incorrectos" (antes decia "Sesion vencida"); con la clave correcta entra al Panel |
| Acceso al administrador no visible | APROBADO | Navegador y `prueba:red`: el index no contiene `adminLink`, texto "Administrador" ni enlace a `erp/`; el ingreso directo a `/interprogrest/erp/` funciona |
| Panel de integraciones en el ERP | APROBADO | Navegador: Atencion al pasajero muestra "Servicio de la web e integraciones" con Web publica/ERP activo y SUTRAN GPS, MTC HRE, MTC manifiesto e ingesta GPS como "Pendiente de credenciales" (sin claves reales configuradas) |
| Normativa SUTRAN y MTC en el index | APROBADO | Navegador: seccion `#normativa` con logotipos MTC (2154x400) y SUTRAN (500x124) cargados, 6 tarjetas y enlaces oficiales; enlace "Normativa" en el menu y pie |
| Pagina completa de normativa | APROBADO | Navegador: `/interprogrest/normativa.html` con 7 secciones, tabla de 9 normas, 10 enlaces oficiales, logotipos cargados y sin desborde horizontal; `prueba:red` valida contenido y CSS |
| Normativa en el ERP | APROBADO | Navegador: `/interprogrest/erp/normativa` con logotipos MTC/SUTRAN, 9 tarjetas, 24 fichas y 9 filas de marco legal; enlace a la version publica |
| Logotipos oficiales | APROBADO | `prueba:red`: `/interprogrest/assets/regulator/mtc.png` y `sutran.png` responden 200 con `image/png` |

## Seleccion de asientos 3D y programacion de asientos

Pruebas automatizadas: `server/tests/seat-layout.test.ts` (5 pruebas) y comprobaciones nuevas de `server/scripts/prueba-red.mjs`.

| Comprobacion | Resultado | Evidencia |
|---|---|---|
| Valida capacidad contra asientos programados | APROBADO | Capacidad 50 con diseno de 63 -> 400; JSON invalido -> 400; fila trasera mayor que columnas -> 400; asiento bloqueado fuera de capacidad -> 400 |
| Interpreta bus economico y VIP | APROBADO | Economico: Piso 1 12 (1-12) + Piso 2 51 (13-63, 12x4 + 3 traseros); VIP: Piso 2 31 (13-43, 10x3 + 1 trasero, pasillo 2+1); disenos legados de un piso siguen funcionando |
| Reprogramacion de vehiculo existente | APROBADO | PATCH con capacidad/diseno inconsistentes -> 400; cambios validos actualizan el vehiculo y la flota |
| API publica y ERP entregan los pisos | APROBADO | `layout.decks` con startNumber/seatCount/rear, placa, marca, modelo, tipo y tarifa reales |
| Reserva en piso superior | APROBADO | Asientos 13 y 63 reservados por la web; duplicado 409; asiento 64 -> 400; ocupados [13,63] y tablero en vivo 61 libres |
| Visor 3D publicado en la web | APROBADO | `assets/seat3d/seat3d.js` y `.css` responden 200; index y app.js montan `CDMSeat3D.mount` |
| Prueba de red con vehiculo de 2 pisos | APROBADO | 49/49, incluida reserva de asiento 63 del piso superior |
| Navegador - web publica | APROBADO | Bus economico CDM-63 (63 asientos): Piso 1 12 (1-12, asiento 4 bloqueado) y Piso 2 51 (13-63); asiento 13 reservado en web, asiento 43 (fila trasera VIP) reservado en el bus VIP-43; resumen y total S/ 190.00; limite de asientos por pasajeros con aviso |
| Navegador - actualizacion en vivo | APROBADO | Con el modal abierto se reservo por API el asiento 20 y el mapa lo marco ocupado y desconto el disponible (39) sin recargar |
| Navegador - reserva completa desde el 3D | APROBADO | Reserva R-20261219-FFAB57 con boletos para asientos 13 y 43 (VIP-43); luego el mapa los muestra ocupados |
| Navegador - programacion en ERP | APROBADO | Alta de vehiculo TST-43 con plantilla VIP (43 asientos, bloqueados 4 y 10); edicion a plantilla 2+2 (63 asientos, bloqueados conservados) |
| Navegador - boleteria con 3D | APROBADO | Viaje VIP-43 muestra los ocupados reales de la web (13, 20, 43); asientos 5 y 15 agregados al formulario de pasajeros; venta V-20261219-61F5C0 por S/ 190.00 y mapa actualizado |
| Navegador - idiomas | APROBADO | Cambio ES/EN traduce la web sin revertir los textos dinamicos del selector 3D |

## Pruebas de la web publica, ERP bajo /interprogrest e impresion

Archivo `server/tests/public.test.ts` + `server/scripts/prueba-red.mjs`.

| # | Comprobacion | Resultado | Evidencia |
|---|---|---|---|
| 1 | `/` redirige a `/interprogrest/` y la web principal sirve el diseno index | APROBADO | HTML con "Tablero en vivo", CSS, JS, logotipo 200 |
| 2 | ERP compilado sirve en `/interprogrest/erp/` | APROBADO | `index.html` con `#root` y bundle JS 200 |
| 3 | API responde en `/interprogrest/api` y en `/api` | APROBADO | `/health` 200 |
| 4 | Catalogo publico lee rutas, escalas y destinos reales de la base | APROBADO | 2 rutas (IDA/REGRESO), 3 destinos, tarifa total 95 |
| 5 | Registro/login de pasajero (usuario o correo) con rol PASAJERO | APROBADO | 201/200; duplicado 409; clave mala 401; cuenta de personal rechazada 403 |
| 6 | Buscador de salidas por fecha y tramo | APROBADO | Salida 08:00, llegada 12:00, tarifa 70, 19 asientos libres |
| 7 | Mapa de asientos publico | APROBADO | Capacidad 20, asiento 20 bloqueado, ocupados vacios |
| 8 | Reserva web en tiempo real | APROBADO | Venta y boletos RESERVADO, total 140; asiento ocupado 409; asiento bloqueado en mapa; reserva visible en cuenta |
| 9 | Ventas pausadas | APROBADO | PATCH settings GERENCIA; reserva 423; BOLETERIA 403 |
| 10 | Impresion de constancia provisional | APROBADO | HTML con "RESERVA - PENDIENTE DE PAGO", `window.print()`, codigo, pasajero, RUC |
| 11 | Confirmar pago de reserva web | APROBADO | Venta PAGADO, boletos CONFIRMADO, pago S/ 140 registrado |
| 12 | Impresion de boleto valido + pase de embarque | APROBADO | "BOLETO DE VIAJE - VALIDO", "PASE DE EMBARQUE", "PENDIENTE DE ABORDAR" |
| 13 | Embarque en tiempo real | APROBADO | `POST /tickets/:code/board` guarda fecha; viaje pasa a ABORDANDO; doble abordaje 409; CAJA 403; BOLETERIA permitida; deshacer embarque |
| 14 | Reserva sin pago no aborda y cancelacion libera asiento | APROBADO | 409 al abordar RESERVADO; cancelar deja venta/boletos ANULADO y asiento libre |
| 15 | Tablero publico `/public/live` | APROBADO | vendidos 2, reservados 0, abordados 2 |
| 16 | Boleto impreso tras abordar | APROBADO | "BOLETO DE VIAJE - ABORDADO" |
| 17 | Asistente con razonamiento hibrido | APROBADO | Rutas desde base, estado de boleto en vivo (ABORDADO), salidas, embarques, fallback con WhatsApp; `reasoning.mode = HIBRIDO` |
| 18 | Libro de Reclamaciones, incidentes y tours | APROBADO | Codigos LR-/IN-/TR-, correlativo anual; seguimiento por BOLETERIA; DESPACHO 403; sin token 401; visibles en cuenta |
| 19 | Auditoria de operaciones web y embarque | APROBADO | RESERVAR_WEB, CONFIRMAR_PAGO, ABORDAR, DESABORDAR, CANCELAR_RESERVA |
| 20 | Impresion en navegador (captura de la plantilla) | APROBADO | Boleto visible con RUC, estado, asiento, barcode, pase de embarque y boton Imprimir |
| 21 | Prueba de red con frontend compilado | APROBADO | 34/34 comprobaciones (publicacion, datos, reserva, impresion, embarque, tablero, asistente, reclamos) |

No se probo con impresora fisica ni con publicacion en un dominio de internet real (requiere DNS/hospedaje de la empresa).

## Pruebas obligatorias (paso a paso)

Archivo `server/tests/flows.test.ts`.

| # | Paso | Resultado | Evidencia |
|---|---|---|---|
| 1 | Crear destino (y terminal) | APROBADO | Alta de LIM, PIS, ICA, NAZ, AQP, TAC; desactivacion de TAC no aparece en lista activa; permiso denegado a BOLETERIA (403) |
| 2 | Crear ruta de ida | APROBADO | Ruta LIM-AQP con 5 escalas; rechazo (400) de tarifa acumulada no creciente |
| 3 | Crear ruta de regreso | APROBADO | Ruta AQP-LIM generada con escalas invertidas, tarifas invertidas y `pairId` cruzado |
| 4 | Agregar escalas | APROBADO | Escalas con orden, ETA/ETD, permanencia, venta desde/hacia y tarifa acumulada |
| 5 | Programar viajes | APROBADO | Diario 08:00 y 20:00, regreso 10:00; reprogramacion no duplica; semanal por dia de semana |
| 6 | Asignar vehiculo | APROBADO | PATCH de viaje con vehiculo ABC-123; validacion de cruce de horario |
| 7 | Asignar conductores | APROBADO | Conductor principal y relevo asignados al viaje |
| 8 | Configurar asientos | APROBADO | Capacidad 40, layout 10x4, asiento 40 bloqueado, tarifa por tramo |
| 9 | Vender pasajes | APROBADO | 3 ventas validas (70 + 90 + 160 = 320); rechazo 409 en tramos superpuestos; mismo asiento 12 vendido en Lima-Ica y en Ica-Arequipa |
| 10 | Procesar pagos | APROBADO | Pago registrado por venta (EFECTIVO, YAPE, TARJETA); resumen de caja del dia = S/ 320 |
| 11 | Generar boletos | APROBADO | Codigo unico por boleto; impresion HTML con codigo, pasajero y asiento |
| 12 | Generar manifiestos | APROBADO | Manifiesto GENERADO con 3 pasajeros; sin MTC no se envia (503) y sigue GENERADO |
| 13 | Registrar Hoja de Ruta | APROBADO | HRE GENERADO con placa, GPS, 2 conductores y 5 escalas; envio a servicio simulado: ACEPTADO; manifiesto OBSERVADO y luego ACEPTADO |
| 14 | Transmitir GPS | APROBADO | Ingesta autenticada por API key; rechazo de placa desconocida, hora adelantada y dispositivo que no corresponde; duplicado detectado; envio por lotes con `access-token` |
| 15 | Recibir confirmaciones SUTRAN | APROBADO | Respuesta con CRC por trama marca ACEPTADA; ultima confirmacion visible en control |
| 16 | Rechazos y reintentos | APROBADO | HTTP 500 -> ERROR_ENVIO con backoff; error por trama -> RECHAZADA; reintento manual -> ACEPTADA; HTTP 401 -> RECHAZADA |
| 17 | Cerrar y auditar | APROBADO | Cierre con resumen (3 boletos, S/ 320); venta posterior 409; auditoria; modulo CARGO completo |

## Concurrencia

Archivo `server/tests/concurrency.test.ts`.

- 6 ventas simultaneas del asiento 9: exactamente 1 confirmada (201) y 5 rechazadas (409).
- 5 ventas simultaneas de asientos distintos: las 5 confirmadas.

## Seguridad

- Login de personal con bcrypt y JWT de 12 h; pasajeros con JWT propio y rol PASAJERO.
- Endpoints sin token: 401. Token falso: 401. Cuenta de personal en area de pasajeros: 403.
- Permisos por rol: BOLETERIA no crea destinos/rutas (403); DESPACHO no vende pasajes (403); CAJA no registra embarques (403); BOLETERIA no ve auditoria (403).
- Ingesta GPS: 503 si no hay API key configurada, 401 si la key no coincide.
- Centro de control y reintentos: solo GERENCIA y DESPACHO_GPS.

## Verificacion en navegador

- Web publica (`/interprogrest/`): rutas y tarjetas generadas desde la base; buscador con salidas reales; **selector 3D de asientos** con bus Cruz de Mayo, pestanas Piso 1 / Piso 2, numeracion real, ocupados/bloqueados, total y reserva completa; tablero en vivo; constancia imprimible. Capturas revisadas en vista movil y escritorio.
- ERP (`/interprogrest/erp/`): login de gerencia; menu completo; **Programacion de viajes** con tabla de flota y programa de asientos editable; **Boleteria y venta** con el selector 3D y venta efectiva; Embarques, Reservas web y Atencion al pasajero con datos reales.

## Incidencias encontradas y corregidas en esta integracion

1. `GET /interprogrest/` respondia 302 por coincidencia de la ruta de redireccion con la barra final; corregido con expresion regular exacta.
2. `/interprogrest/api/health` respondia 401 al pasar por routers con `authRequired`; health e integraciones se registran tambien dentro del router de API.
3. Login de la web publica fallaba con `Cannot read properties of null (reading 'reset')` al usar `e.currentTarget` despues de `await`; se captura el formulario antes de la peticion (tambien en incidentes).
4. La ocupacion de asientos no consideraba reservas web pendientes; ahora `RESERVADO` y `CONFIRMADO` bloquean asientos y `ANULADO` los libera.
5. Prueba `flows.test.ts` tenia la referencia `state.desborde`; corregida.
6. `audit()` fallaba con acciones publicas sin usuario; ahora acepta usuario nulo y rol PASAJERO.
7. Se eliminaron destinos fijos Lima-Chiclayo de la web; todo sale de la base.
8. El traductor `i18n.js` revertia los textos dinamicos a su primer valor (contadores del selector 3D, tablero): el `MutationObserver` restauraba el texto original en cada cambio; ahora actualiza la fuente cuando detecta un cambio externo y omite `data-no-i18n`.
9. El paquete 3D para la web publica fallaba con `process is not defined`; se define `process.env.NODE_ENV=production` en la compilacion del visor.
10. El visor 3D tiene respaldo si no hay WebGL o si el script no carga (mapa 2D por pisos).

## Pendientes externos (no verificables en este entorno)

1. **SUTRAN GPS real**: falta URL oficial, token de la Empresa de Monitoreo Vehicular, IP autorizada y manual tecnico de respuesta. Validar `parseSutranResponse` antes de activar.
2. **MTC HRE y manifiesto**: faltan URL/WSDL y accesos entregados por el MTC. Validar `interpretOfficialResponse`.
3. **Publicacion en internet**: dominio/subdominio y hospedaje persistente de la empresa; el servidor ya publica todo bajo `/interprogrest` y la prueba de red local pasa.
4. **SQL Server**: no hay instancia disponible en este equipo; el CI incluye `sqlserver-migration-check`.
5. **CI/CD**: el flujo de GitHub Actions existe; faltan repositorio y secretos.
6. **Monitoreo y respaldos**: definidos en README; faltan configurarlos en produccion.
7. **Impresora fisica** y dispositivos GPS reales.
