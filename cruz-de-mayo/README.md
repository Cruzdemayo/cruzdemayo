# Cruz de Mayo Interprovinciales — MVP

Sistema Node.js para reservas interprovinciales con buscador de Lima ↔ Chiclayo, horarios de la agencia, flota por tipo/placa/padrón, selección y bloqueo de asientos, registro de pasajeros, emisión de ticket provisional, panel central y Libro de Reclamaciones.

## Ejecutar

Requiere Node.js 18 o superior.

```bash
npm start
```

- Web: `http://localhost:3000`
- Administración: `http://localhost:3000/admin.html`

Acceso inicial de administración (separado del acceso de pasajeros): usuario `Chipana`, clave `chipana0000*`. Se guarda en hash scrypt; cámbiala en **Seguridad** después del primer ingreso. El administrador entra desde `/admin.html`; el login de pasajeros no admite cuentas de administración.

## Operación central

1. En **Flota**, registra identificación del bus, placa, padrón y tipo (VIP 43 o Doble piso 63).
2. En **Horarios**, publica la ruta, fecha, horas, bus y tarifa oficial. La web comienza sin salidas ni buses precargados.
3. Usa **Asientos** en cada salida para ver el manifiesto: vendidos, bloqueados y libres. Puedes bloquear o habilitar asientos libres.
4. El control **Pausar ventas** detiene nuevas reservas en el servidor. Las reservas existentes siguen visibles en la central.
5. En **Reservas**, consulta al pasajero, DNI, teléfono, agencia, bus, asientos y ticket. Cambia el estado a pagada solo después de confirmar el pago.
6. En **Usuarios**, crea pasajeros o desactiva/habilita cuentas. Los cambios de reservas, usuarios y flota se actualizan automáticamente en el panel.

Los pasajeros se registran con nombre, apellidos, nombre de usuario, DNI, teléfono, correo y contraseña. Pueden iniciar sesión con su nombre de usuario o correo y contraseña. Luego eligen la salida y asiento, y reciben una constancia/ticket provisional imprimible. El documento queda visible en la central. Tras cobrar en la agencia y validar el pago, el mismo ticket aparece como validado.

La selección de idioma está disponible en la web y en administración. Español, inglés y quechua se pueden cambiar sin salir de la página; la preferencia queda guardada en ese navegador. La traducción de quechua usa vocabulario general sureño y conserva algunos nombres oficiales y términos empresariales en español.

## Límites para producción

No hay pasarela de pago conectada: el ticket provisional no es válido para abordar hasta el cobro y validación de la agencia. El cobro online requiere proveedor, cuenta de comercio y credenciales/API que la empresa debe facilitar. El panel no envía SMS ni correos; conserva reservas y las muestra mediante actualización periódica del tablero.

Este MVP almacena datos en archivos JSON en `data/` y las sesiones viven en memoria. Para publicar el servicio, migra a una base de datos transaccional, usa HTTPS, copias de seguridad, monitoreo, envío de correo y una política de privacidad aprobada. La traducción de quechua debe revisarse con hablantes de la variante local antes de publicarla como versión final.

## Preparación para publicar con Docker

Se incluye `Dockerfile` y `compose.yaml`. El contenedor usa un volumen persistente para los archivos de datos y expone `/health` para las comprobaciones del host. Define `ADMIN_USERNAME` y `ADMIN_PASSWORD` como secretos del proveedor; en producción la clave debe tener al menos 16 caracteres. No copies `.env` ni `data/` a un repositorio público. Este MVP está pensado para una instancia única: antes de manejar reservas reales, sustituye el almacenamiento JSON y las sesiones en memoria por una base de datos y sesiones persistentes.

El asistente de la web responde preguntas frecuentes con reglas preparadas y deriva a WhatsApp; no usa un modelo generativo. La información de rutas, precios y horarios depende de lo que cargue la agencia.
