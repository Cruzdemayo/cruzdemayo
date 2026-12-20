# CRUZ DE MAYO ERP

Plataforma para la administracion del transporte interprovincial de pasajeros de Empresa de Transportes y Servicios Cruz de Mayo S.A.C., con el modulo adicional CRUZ DE MAYO CARGO.

Incluye la **web publica principal** con el diseno `index` de la carpeta `cruz-de-mayo`, conectada en tiempo real a la misma base de datos del ERP: rutas y destinos dinamicos, buscador de salidas, **selector de asientos 3D por pisos**, reservas web, boletos/pases de embarque imprimibles, tablero de salidas y embarques en vivo y asistente con razonamiento hibrido (reglas + datos en vivo).

## Estado de esta entrega

Entrega funcional verificada localmente (API, base de datos, web publica, ERP, pruebas automatizadas y prueba de red con el frontend compilado). No esta desplegada en un dominio de internet. Revise "Pendientes externos" antes de planificar la puesta en produccion.

## Rutas publicadas (un solo servidor Node)

| URL | Contenido |
|---|---|
| `http://127.0.0.1:4000/` | Redirige a `/interprogrest/` |
| `/interprogrest/` | Web publica principal (diseno Cruz de Mayo) |
| `/interprogrest/erp/` | ERP administrativo (React + Vite) |
| `/interprogrest/api/...` | API REST (tambien disponible en `/api/...`) |

El servidor Express sirve la web publica (`web/public-site`) y el ERP compilado (`web/dist`) bajo `/interprogrest`. El mapa completo de modulos, pantallas, tablas y endpoints esta en `docs/MAPA_COMPLETO.md`.

## Estructura

- `server/`: API REST (Node.js, TypeScript, Express, Prisma, Zod, JWT).
- `server/prisma/schema.prisma`: modelo de datos (SQLite en desarrollo, SQL Server en produccion).
- `web/`: ERP React + Vite (base `/interprogrest/erp/`; configurable con `VITE_BASE`).
- `web/public-site/`: web publica principal (copia adaptada de `cruz-de-mayo/public`); incluye el visor 3D compilado en `assets/seat3d/`.
- `web/src/components/SeatPicker3D.tsx` y `web/src/seat3d/entry.tsx`: selector de asientos 3D (ERP + web publica).
- `web/vite.seat3d.config.ts`: compilacion del visor 3D como script autonomo (`CDMSeat3D`).
- `cruz-de-mayo/`: proyecto original de referencia (se conserva sin cambios; su `admin.html` fue reemplazado por el ERP).
- `server/scripts/prueba-red.mjs`: prueba de red de extremo a extremo contra el servidor de produccion local.
- `.github/workflows/ci.yml`: CI (pruebas, build y validacion del esquema contra SQL Server).
- `docs/INFORME_PRUEBAS.md`: informe de pruebas, incidencias y pendientes externos.
- `docs/API.md`: referencia de la API.
- `docs/MAPA_COMPLETO.md`: mapeo completo del sistema.

## Puesta en marcha local

```bash
npm install
cd server
cp .env.example .env
npx prisma generate
npx prisma db push
npx tsx prisma/seed.ts
npm run dev            # API + web publica + ERP compilado en http://127.0.0.1:4000
```

Para desarrollar el ERP con recarga en caliente (opcional):

```bash
cd web
npm run dev            # http://127.0.0.1:5173/interprogrest/erp/
```

La web publica se visualiza en `http://127.0.0.1:4000/interprogrest/` y el ERP en `http://127.0.0.1:4000/interprogrest/erp/`.

El acceso al administrador **no se muestra en la web publica** (sin boton ni enlace visible). Se ingresa directo por la ruta `/interprogrest/erp/`; el ERP compilado esta en la carpeta `web/dist` y su codigo fuente en `web/src` (pantalla de login: `web/src/pages/Login.tsx`).

Un solo administrador gestiona la web publica, el ERP, la sede (taquilla, embarques, caja, atencion) y todas las integraciones. El login del ERP acepta usuario o correo:

| Usuario | Clave | Rol | Alcance |
|---|---|---|---|
| chipanalimanorte | chipana010203 | GERENCIA | Acceso total: todos los modulos, usuarios, configuracion de ventas web, Centro de Control SUTRAN, auditoria e integraciones |

El seed crea solo ese administrador. Se puede cambiar con `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD` y `SEED_ADMIN_EMAIL`. Con `SEED_STAFF=1` se crean ademas cuentas operativas opcionales (boleteria, caja, despacho) para delegar tareas. El administrador puede crear o desactivar usuarios con `username` desde `POST /api/users` (el acceso se corta al instante al desactivar la cuenta). El seed antiguo de 4 cuentas separadas ya no se crea.

El ERP usa la misma paleta de la web publica (navy `#092a48`, azul `#12618d`, teal `#149c98`, dorado `#d9a94a`, fondo `#f8f7f3`); el rojo solo queda para mensajes de error. En **Atencion al pasajero** el administrador ve el estado de las integraciones (SUTRAN GPS, MTC HRE, MTC manifiesto, ingesta GPS) sin exponer claves.

### Normativa SUTRAN y MTC

- **Web publica:** bloque `#normativa` en el index (enlace "Normativa" en el menu y en el pie) con los logotipos del MTC y la SUTRAN.
- **Pagina completa:** `/interprogrest/normativa.html` (`web/public-site/normativa.html` + `normativa.css`): marco legal (Ley 27181, D.S. 017-2009-MTC, D.S. 016-2009-MTC, HRE, manifiesto, GPS, velocidades, Ley 29571), obligaciones de la empresa, jornada y velocidad, derechos y deberes del pasajero, documentos de porte, fiscalizacion, checklist operativo y canales oficiales.
- **ERP:** pantalla **Normativa SUTRAN y MTC** (`/normativa`, `web/src/pages/Normativa.tsx`) con el mismo contenido y enlace a la version publica.
- **Logotipos:** `web/public-site/assets/regulator/mtc.png` y `sutran.png` (se sirven bajo `/interprogrest/assets/regulator/`). Es documentacion informativa: prevalece el texto oficial publicado en El Peruano.

Los destinos, rutas, viajes, flota y tarifas se crean desde el ERP; la web publica no tiene datos fijos. Los pasajeros crean su cuenta desde la web (rol `PASAJERO`).

## Flujo de boletos en tiempo real

1. La web publica muestra salidas reales por fecha y tramo, tarifa y asientos libres (`GET /api/public/departures`, `/api/public/live`).
2. El pasajero elige asiento y genera una reserva provisional (`POST /api/public/reservations`): bloquea el asiento en la base.
3. En el ERP, **Reservas web** confirma el pago recibido en agencia (`POST /api/sales/:id/confirm`); el boleto pasa a valido y se puede imprimir con su pase de embarque.
4. En **Salidas y embarques en vivo** (ERP) se registra el abordaje por codigo de boleto (`POST /api/tickets/:code/board`), se abre el embarque, se inicia ruta o se cierra el viaje.
5. El tablero publico y el mapa de asientos se actualizan cada 10 segundos con los datos reales. El asistente consulta el estado del boleto, rutas, salidas y embarques en vivo.

## Seleccion 3D de asientos

El diseno 3D adjunto (bus interprovincial con marca Cruz de Mayo, pisos, mapa de asientos, leyenda y resumen) esta integrado como componente real en React Three Fiber (`web/src/components/SeatPicker3D.tsx`), usado en dos lugares:

- **Web publica:** el modal "Selecciona tus asientos" monta el visor mediante `web/public-site/assets/seat3d/seat3d.js` (`window.CDMSeat3D.mount`).
- **ERP Boleteria y venta:** el mismo componente se usa directamente como React para elegir asientos del viaje.

Datos reales: el bus 3D, la plomada/placa, los pisos, los numeros de asiento, los ocupados, los bloqueados y el total salen de la base del ERP. La ocupacion se actualiza cada 8 segundos mientras el modal esta abierto; si un asiento elegido se ocupa, se retira y se avisa. Si el navegador no tiene WebGL, el mapa 2D por pisos sigue funcionando (respaldo automatico).

### Programacion de asientos (ERP)

En **Programacion de viajes > flota**, cada vehiculo programa sus asientos con plantillas o a medida:

| Programa | Pisos | Total | Disposicion |
|---|---|---|---|
| Un piso | 1 | capacidad libre | 2+2 |
| Dos pisos 2+2 (Económico) | Piso 1: 3x4; Piso 2: 12x4 + 3 traseros | 63 | 2+2 con fila trasera de 3 |
| Dos pisos 2+1 VIP | Piso 1: 3x4; Piso 2: 10x3 + 1 trasero | 43 | 2+1 con asiento trasero |
| Personalizado | 2 pisos con filas, columnas y traseros propios | calculado | columnas 4 = 2+2; 3 = 2+1; 2 = 1+1 |

La numeracion es correlativa: primero el Piso 1 y luego el Piso 2. Los asientos bloqueados se indican en el mismo formulario. El backend valida que la capacidad coincida con los asientos programados (400 si no coincide), y el mismo diseno rige para la web publica, boleteria, embarques y boletos. Flujo probado: crear vehiculo, editar asientos de un vehiculo existente y vender/reservar asientos de ambos pisos.

Compilar el visor para la web publica:

```bash
cd web
npm run build:seat3d   # genera public-site/assets/seat3d/seat3d.js y seat3d.css
```

`npm run build` en `web` compila el ERP y tambien el visor 3D.

## Impresion

- Boleto + pase de embarque: `/interprogrest/api/public/tickets/:code/print` (publico por codigo) y `/api/tickets/:code/print` (personal autenticado).
- La plantilla compartida esta en `server/src/services/ticketPrint.ts` e incluye razon social, RUC, codigo, pasajero, DNI, ruta, salida, vehiculo, asiento, tarifa, pago, venta y estado de embarque (`RESERVA - PENDIENTE DE PAGO`, `BOLETO DE VIAJE - VALIDO`, `BOLETO DE VIAJE - ABORDADO`, `ANULADO`).
- Hoja de Ruta Electronica: `/api/hre/:id/print`.
- Prueba realizada: generacion HTML validada en pruebas y en navegador (captura de la plantilla). No se probo impresora fisica.

## Pruebas

```bash
cd server
npm test               # Vitest: 34 pruebas (flujo 17 pasos, web publica/ERP, asientos 3D/2 pisos, administrador unico, concurrencia, SUTRAN/MTC)
npm run prueba:red     # 49 comprobaciones HTTP contra el servidor de produccion local (requiere build web)
```

Las pruebas usan una base SQLite temporal (`prisma/test.db`); la prueba de red usa `prisma/prueba-red.db`. Ambas se eliminan al terminar y nunca tocan `dist` ni `dev.db`. Los servicios externos se prueban con un servidor HTTP local de doble (mock) solo dentro de las pruebas.

Antes de `prueba:red`, compile el frontend: `cd web && npm run build`.

## SQL Server en produccion

El esquema usa SQLite para desarrollo local. Para produccion:

```bash
cd server
node scripts/use-sqlserver.mjs sqlserver
# defina DATABASE_URL="sqlserver://USUARIO:CLAVE@SERVIDOR:1433;database=cruz_de_mayo;encrypt=true"
npx prisma db push        # o npx prisma migrate deploy con migraciones generadas contra SQL Server
```

Con `DB_PROVIDER=sqlserver` las ventas y reservas web usan transacciones con aislamiento `Serializable` para impedir la doble venta de asientos.

## Integraciones oficiales (SUTRAN y MTC)

No hay URLs, tokens ni codigos de respuesta inventados en el codigo.

- **SUTRAN GPS** (`server/src/services/sutranGps.ts`): envia las tramas al URL oficial de `SUTRAN_GPS_API_URL` con la cabecera `access-token` (`SUTRAN_GPS_TOKEN`). Una trama solo pasa a `ACEPTADA` si la respuesta oficial la confirma de forma explicita. Sin URL/token las tramas quedan `PENDIENTE` y no se envia nada.
- **MTC Hoja de Ruta Electronica y manifiesto** (`server/src/services/mtc.ts`): envia al URL oficial configurado en `MTC_HRE_API_URL` / `MTC_MANIFEST_API_URL`. Sin configuracion el documento queda `GENERADO` y el envio responde 503. Si el servicio responde sin aceptacion explicita, el documento queda `ENVIADO`, no `ACEPTADO`.

## Asistente con razonamiento hibrido

`POST /api/public/assistant` combina reglas deterministas de intencion con consultas en vivo a la base (rutas, salidas, tarifas, flota, estado de boleto por codigo T-/R-, embarques del dia). Devuelve `reasoning.mode = "HIBRIDO"` y las fuentes usadas. No usa un modelo generativo ni inventa horarios o precios: si no hay datos, indica consultar por WhatsApp.

## Despliegue previsto

El sistema completo se publica desde el servidor Node (un solo proceso sirve web publica, ERP y API bajo `/interprogrest`):

1. Compilar: `npm run build` en la raiz (compila `server` y `web`; el ERP queda en `web/dist` con base `/interprogrest/erp/`).
2. Ejecutar: `cd server && npm start` con las variables de `.env.example` y `WEB_ROOT` apuntando a la carpeta `web` si hace falta.
3. Publicar detras de HTTPS en el dominio o subdominio de la empresa (por ejemplo `https://cruzademayo.pe/interprogrest/`).
4. Base de datos: SQL Server con respaldos programados.

Si solo se publica el ERP en Vercel: directorio `web`, variable `VITE_BASE=/` y `VITE_API_URL` con la URL publica de la API (por ejemplo `https://api.cruzademayo.pe/interprogrest/api`). La web publica (`web/public-site`) y la API requieren el servidor Node.

## Respaldos y recuperacion

- SQL Server: configurar respaldos completos diarios y de registro cada hora (`BACKUP DATABASE`), con copia fuera del servidor.
- SQLite local: el archivo `server/prisma/dev.db` es la base completa.
- Los documentos oficiales (HRE, manifiestos) y las respuestas de integracion quedan en la base (`HreDocument`, `Manifest`, `IntegrationLog`, `GpsFrame`).

## Auditoria

Cada operacion relevante (login, creacion/edicion, ventas, reservas web, confirmaciones de pago, embarques, anulaciones, programacion, cierre de viaje, envios oficiales, reintentos) se guarda en `AuditLog` con usuario, fecha, accion, entidad y detalle. Se consulta en `GET /api/audit` (GERENCIA y DESPACHO_GPS).
