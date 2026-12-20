import { prisma } from '../db.js';
import { getRouteStops, fareBetween } from './fares.js';
import { peruDateOf, peruInstant, peruNow } from '../time.js';

export interface AssistantSource {
  type: string;
  detail: string;
}

export interface AssistantReply {
  answer: string;
  intent: string;
  reasoning: { mode: 'HIBRIDO'; rules: string[]; liveData: string[] };
  sources: AssistantSource[];
  whatsapp: string;
}

const WHATSAPP = '51950838517';

function norm(text: string) {
  return text
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function peruDateTime(instant: Date | string) {
  const d = new Date(instant);
  return new Date(d.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

function money(n: number) {
  return `S/ ${Number(n).toFixed(2)}`;
}

const STATE_LABEL: Record<string, string> = {
  PROGRAMADO: 'Programado',
  EMBARQUE_ABIERTO: 'Embarque abierto',
  ABORDANDO: 'Abordando',
  EN_RUTA: 'En ruta',
  FINALIZADO: 'Finalizado',
  CANCELADO: 'Cancelado',
  RETRASADO: 'Retrasado',
};

/**
 * Hybrid reasoning assistant: deterministic intent rules select the answer
 * template, and live ERP data (routes, trips, seats, tickets, boarding) fills
 * the facts. It never invents schedules or prices: when there is no data in
 * the database it says so and routes the user to WhatsApp sales.
 */
export async function answerPublicQuestion(rawMessage: string): Promise<AssistantReply> {
  const q = norm(rawMessage);
  const rules: string[] = [];
  const liveData: string[] = [];
  const sources: AssistantSource[] = [];

  const reply = (intent: string, answer: string): AssistantReply => ({
    answer,
    intent,
    reasoning: { mode: 'HIBRIDO', rules, liveData },
    sources,
    whatsapp: WHATSAPP,
  });

  // 1. Ticket / reservation status by code (live lookup).
  const codeMatch = rawMessage.toUpperCase().match(/\b(T|R)-[A-Z0-9]{4,}-[A-Z0-9]{4,}\b/);
  if (codeMatch) {
    rules.push('intent.ticket_code');
    const found = codeMatch[0];
    const ticket = await prisma.ticket.findUnique({
      where: { code: found },
      include: { trip: { include: { route: true, vehicle: true } } },
    });
    if (ticket) {
      liveData.push(`Ticket ${ticket.code}`);
      sources.push({ type: 'Ticket', detail: ticket.code });
      const state =
        ticket.status === 'ANULADO'
          ? 'ANULADO'
          : ticket.status === 'RESERVADO'
            ? 'RESERVA pendiente de pago en agencia (no válida para abordar)'
            : ticket.boardedAt
              ? `BOLETO PAGADO y ABORDADO el ${peruDateTime(ticket.boardedAt)} (hora Perú)`
              : 'BOLETO PAGADO y válido, pendiente de abordar';
      return reply(
        'ticket_status',
        `Tu boleto ${ticket.code} (${ticket.passengerName}) está: ${state}. Ruta ${ticket.originName} → ${ticket.destinationName}, salida ${peruDateTime(ticket.trip.departureAt)}. Puedes imprimirlo desde "Mi cuenta" o en /interprogrest/api/public/tickets/${ticket.code}/print.`,
      );
    }
    const sale = await prisma.sale.findUnique({ where: { number: found }, include: { tickets: true, trip: { include: { route: true } } } });
    if (sale) {
      liveData.push(`Sale ${sale.number}`);
      sources.push({ type: 'Sale', detail: sale.number });
      const state = sale.status === 'PAGADO' ? 'PAGADA y validada' : sale.status === 'RESERVADO' ? 'RESERVA pendiente de pago en agencia' : 'ANULADA';
      return reply(
        'ticket_status',
        `Tu reserva ${sale.number} está ${state}. Viaje ${sale.trip.code} (${sale.trip.route.name}), salida ${peruDateTime(sale.trip.departureAt)}, asientos ${sale.tickets.map((t) => t.seatNumber).join(', ')}, total ${money(sale.total)}.`,
      );
    }
    return reply('ticket_status', `No encontré el código ${found} en el sistema. Revisa que esté completo o escríbenos por WhatsApp al 950 838 517.`);
  }

  // 2. Human advisor / WhatsApp / contact.
  if (/asesor|whatsapp|humano|persona|llamar|telefono|contact|ventas/.test(q)) {
    rules.push('intent.advisor');
    return reply(
      'advisor',
      `Puedes escribir con el equipo de ventas por WhatsApp al 950 838 517 (wa.me/${WHATSAPP}). La respuesta del asesor depende de su disponibilidad.`,
    );
  }

  // 3. Boarding / embarques en tiempo real.
  if (/embarque|abordar|abordaje|salida en tiempo real|en vivo|tablero/.test(q)) {
    rules.push('intent.boarding');
    const today = peruDateOf(new Date());
    const start = peruInstant(today, '00:00');
    const end = new Date(start.getTime() + 24 * 3600_000);
    const trips = await prisma.trip.findMany({
      where: { departureAt: { gte: start, lt: end }, route: { active: true } },
      include: { route: true, vehicle: true, tickets: { where: { status: { in: ['CONFIRMADO', 'RESERVADO'] } }, select: { status: true, boardedAt: true } } },
      orderBy: { departureAt: 'asc' },
      take: 8,
    });
    liveData.push(`Trip hoy ${today}`);
    sources.push({ type: 'Trip + Ticket', detail: `salidas ${today}` });
    if (!trips.length) {
      return reply('boarding', 'Hoy no hay salidas programadas en el sistema. Puedes ver el tablero en vivo y las próximas salidas en la sección "Salidas y embarques en tiempo real" de la web.');
    }
    const lines = trips.map((t) => {
      const sold = t.tickets.filter((x) => x.status === 'CONFIRMADO').length;
      const boarded = t.tickets.filter((x) => x.status === 'CONFIRMADO' && x.boardedAt).length;
      const reserved = t.tickets.filter((x) => x.status === 'RESERVADO').length;
      const state = t.status === 'ABORDANDO' ? 'Abordando' : t.status === 'EN_RUTA' ? 'En ruta' : t.status === 'FINALIZADO' ? 'Finalizado' : t.status === 'CANCELADO' ? 'Cancelado' : 'Programado';
      return `• ${peruDateTime(t.departureAt).slice(11)} ${t.route.name} (${t.vehicle?.plate ?? 'sin bus'}): ${state}, ${boarded}/${sold} abordados, ${reserved} reservas por pagar`;
    });
    return reply('boarding', `Tablero de embarques de hoy (${today}, hora Perú):\n${lines.join('\n')}\nEl embarque se abre 2 horas antes de la salida. Presenta tu DNI y boleto pagado.`);
  }

  // 4. Routes / destinations.
  if (/ruta|destino|ciudades|donde viajan|que rutas/.test(q)) {
    rules.push('intent.routes');
    const routes = await prisma.route.findMany({
      where: { active: true },
      include: { stops: { orderBy: { stopOrder: 'asc' }, include: { destination: true } } },
      orderBy: { id: 'asc' },
    });
    liveData.push('Route + RouteStop');
    sources.push({ type: 'Route', detail: `${routes.length} rutas activas` });
    if (!routes.length) {
      return reply('routes', 'La agencia aún no publicó rutas activas. Escríbenos por WhatsApp al 950 838 517 para consultar disponibilidad.');
    }
    const lines = routes
      .filter((r) => r.stops.length >= 2)
      .map((r) => `• ${r.name} (${r.direction}) — ${r.stops.map((s) => s.destination.city).join(' → ')}`);
    return reply('routes', `Rutas activas publicadas por la agencia:\n${lines.join('\n')}\nPuedes buscar salidas por fecha en la sección de reserva.`);
  }

  // 5. Fares.
  if (/tarifa|precio|cuanto cuesta|costo|pasaje/.test(q)) {
    rules.push('intent.fares');
    const routes = await prisma.route.findMany({
      where: { active: true },
      include: { stops: { orderBy: { stopOrder: 'asc' }, include: { destination: true } } },
      orderBy: { id: 'asc' },
    });
    liveData.push('RouteStop.fareFromOrigin');
    sources.push({ type: 'RouteStop', detail: 'tarifas acumuladas' });
    const lines: string[] = [];
    for (const r of routes) {
      if (r.stops.length < 2) continue;
      const total = r.stops[r.stops.length - 1].fareFromOrigin;
      lines.push(`• ${r.name}: desde ${money(0)} hasta ${money(total)} (tarifa completa ${r.stops[0].destination.city} → ${r.stops[r.stops.length - 1].destination.city})`);
    }
    return reply('fares', lines.length ? `Tarifas vigentes por ruta:\n${lines.join('\n')}\nLa tarifa final de cada tramo se calcula al elegir origen y destino.` : 'Aún no hay tarifas publicadas. Consulta con ventas por WhatsApp.');
  }

  // 6. Schedules / next departures (live data, optionally filtered by a mentioned city).
  if (/horario|salida|llegada|cuando|fecha|proxima|proximas|viaje|viajar|disponib/.test(q)) {
    rules.push('intent.schedules');
    const now = new Date();
    const start = peruInstant(peruDateOf(now), '00:00');
    const end = new Date(start.getTime() + 3 * 24 * 3600_000);
    const allRoutes = await prisma.route.findMany({ where: { active: true }, include: { stops: { include: { destination: true } } } });
    const mentioned = allRoutes.find((r) => r.stops.some((s) => q.includes(norm(s.destination.city))));
    const trips = await prisma.trip.findMany({
      where: {
        departureAt: { gte: start, lt: end },
        status: { in: ['PROGRAMADO', 'ABORDANDO'] },
        route: { active: true, ...(mentioned ? { id: mentioned.id } : {}) },
      },
      include: { route: true, vehicle: true },
      orderBy: { departureAt: 'asc' },
      take: 5,
    });
    liveData.push('Trip + Vehicle');
    sources.push({ type: 'Trip', detail: `${trips.length} próximas salidas` });
    if (!trips.length) {
      const label = mentioned ? `para ${mentioned.name}` : '';
      return reply('schedules', `No hay salidas programadas ${label}en los próximos 3 días. La agencia publica sus horarios en el sistema; consulta fechas en el buscador o por WhatsApp al 950 838 517.`);
    }
    const lines = trips.map((t) => `• ${peruDateTime(t.departureAt)} — ${t.route.name} (${t.direction}) — bus ${t.vehicle?.plate ?? 'por asignar'}`);
    return reply('schedules', `Próximas salidas publicadas (hora Perú):\n${lines.join('\n')}\nElige asientos en el buscador para ver disponibilidad exacta.`);
  }

  // 7. Seats / buses.
  if (/asiento|bus|piso|vip|capacidad|libre|ocupado/.test(q)) {
    rules.push('intent.seats');
    const vehicles = await prisma.vehicle.findMany({ where: { active: true }, orderBy: { plate: 'asc' } });
    liveData.push('Vehicle');
    sources.push({ type: 'Vehicle', detail: `${vehicles.length} vehículos activos` });
    return reply(
      'seats',
      vehicles.length
        ? `Flota activa: ${vehicles.map((v) => `${v.plate} (${v.capacity} asientos)`).join(', ')}. Al buscar una salida y pulsar "Elegir asientos" verás el mapa real de asientos ocupados y disponibles para tu tramo.`
        : 'No hay vehículos activos publicados todavía. Consulta con ventas por WhatsApp.',
    );
  }

  // 8. Account, reservations, payment, printing.
  if (/cuenta|registr|usuario|contrasena|clave|reserva|comprar|pasaje|boleto|ticket|pagar|pago|imprimir/.test(q)) {
    rules.push('intent.account');
    return reply(
      'account',
      'Crea tu cuenta o inicia sesión en "Mi cuenta". Busca tu salida, elige asientos y genera una reserva provisional. El pago se realiza en la agencia; cuando el personal confirma el pago, tu boleto queda validado y puedes imprimirlo con su pase de embarque desde "Mis viajes".',
    );
  }

  // 9. Agency / terminal.
  if (/agencia|terminal|plaza norte|direccion|sede/.test(q)) {
    rules.push('intent.agency');
    return reply('agency', 'La atención principal es en el Gran Terminal Terrestre Plaza Norte, Independencia, Lima (ventanilla por confirmar). Llama al 950 838 517 antes de ir. En la web encontrarás la sección de agencias con el mapa.');
  }

  // 10. Complaints / incidents.
  if (/reclamo|queja|incidente|problema|devolucion/.test(q)) {
    rules.push('intent.support');
    return reply('support', 'Puedes registrar tu reclamo o queja en el Libro de Reclamaciones de la web (recibirás un código de constancia) o reportar un incidente en la sección de seguridad. El plazo máximo de respuesta es de 15 días hábiles.');
  }

  // 11. Greeting / fallback.
  if (/hola|buenos dias|buenas tardes|buenas noches|ayuda/.test(q)) {
    rules.push('intent.greeting');
    return reply('greeting', '¡Hola! Puedo ayudarte con rutas, próximas salidas, tarifas, disponibilidad de asientos, estado de tu reserva o boleto y embarques en tiempo real. ¿Qué necesitas?');
  }

  rules.push('intent.fallback');
  return reply(
    'fallback',
    'No tengo información suficiente para esa consulta. Puedo orientarte con rutas, salidas publicadas, tarifas, asientos, estado de tu boleto (envía tu código T-... o R-...) y embarques en tiempo real. Para atención personal escribe al WhatsApp 950 838 517.',
  );
}

// Re-export helper used by tests to verify fare calculation stays consistent.
export { getRouteStops, fareBetween };
