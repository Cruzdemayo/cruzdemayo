import { prisma } from '../db.js';
import { HttpError } from '../errors.js';

export interface StopInfo {
  id: number;
  stopOrder: number;
  etaMinutes: number;
  etdMinutes: number;
  allowsBoarding: boolean;
  allowsAlighting: boolean;
  fareFromOrigin: number;
  destinationId: number;
  destinationName: string;
}

export async function getRouteStops(routeId: number): Promise<StopInfo[]> {
  const stops = await prisma.routeStop.findMany({
    where: { routeId },
    orderBy: { stopOrder: 'asc' },
    include: { destination: true },
  });
  return stops.map((s) => ({
    id: s.id,
    stopOrder: s.stopOrder,
    etaMinutes: s.etaMinutes,
    etdMinutes: s.etdMinutes,
    allowsBoarding: s.allowsBoarding,
    allowsAlighting: s.allowsAlighting,
    fareFromOrigin: s.fareFromOrigin,
    destinationId: s.destinationId,
    destinationName: s.destination.city,
  }));
}

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Fare for a trip between two stops = accumulated fare at destination minus accumulated fare at origin. */
export function fareBetween(from: StopInfo, to: StopInfo): number {
  if (from.stopOrder >= to.stopOrder) throw new HttpError(400, 'El tramo debe ir de una escala anterior a una posterior');
  const fare = roundMoney(to.fareFromOrigin - from.fareFromOrigin);
  if (fare <= 0) throw new HttpError(400, 'Tarifa no configurada para el tramo');
  return fare;
}

export function resolveSegment(stops: StopInfo[], originStopId: number, destinationStopId: number) {
  const from = stops.find((s) => s.id === originStopId);
  const to = stops.find((s) => s.id === destinationStopId);
  if (!from || !to) throw new HttpError(400, 'Escala de origen o destino no pertenece a la ruta del viaje');
  if (!from.allowsBoarding) throw new HttpError(400, `No se venden pasajes desde ${from.destinationName}`);
  if (!to.allowsAlighting) throw new HttpError(400, `No se venden pasajes hacia ${to.destinationName}`);
  if (from.stopOrder >= to.stopOrder) throw new HttpError(400, 'El destino debe estar despues del origen');
  return { from, to, fare: fareBetween(from, to) };
}
