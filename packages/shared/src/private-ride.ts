/**
 * Preço sugerido da corrida particular.
 * Regras: valores SEMPRE inteiros (arredondados para cima); mínimo nunca abaixo de R$ 10;
 * acima de 30 km pode haver desconto, informado pelo motorista, que nunca leva o preço abaixo do mínimo.
 */
export const MIN_PRICE = 10;
export const LONG_TRIP_KM = 30;
export const MAX_DISCOUNT_PCT = 50;

export interface PrivateRideInput {
  km: number;
  minutes: number;
  costPerKm: number;
  minPerKm: number;
  minPerHour: number;
  discountPct?: number; // 0..50; só vale quando km > 30
}

export interface PrivateRidePrice {
  suggested: number; // preço final (inteiro)
  minimum: number; // piso (inteiro, >= 10)
  cost: number; // custo do carro na distância (2 casas, informativo)
  priceBeforeDiscount: number;
  discountPct: number; // desconto efetivamente aplicado (0 se km <= 30)
  discountAmount: number; // inteiro
  discountLimited: boolean; // true se o piso impediu o desconto total
  discountAvailable: boolean; // km > 30
}

// tolerância para que 18.0000000001 não vire 19
const ceil = (n: number) => Math.ceil(Number(n.toFixed(6)));

export function priceRide(i: PrivateRideInput): PrivateRidePrice {
  const cost = i.km * i.costPerKm;
  const floor = i.km * i.costPerKm * 1.3; // custo do carro + 30%
  const minimum = Math.max(MIN_PRICE, ceil(Math.max(floor, cost)));
  const wanted = Math.max(i.km * i.minPerKm, (i.minutes / 60) * i.minPerHour, floor);
  const before = Math.max(minimum, ceil(wanted));

  const available = i.km > LONG_TRIP_KM;
  const pct = available ? Math.min(MAX_DISCOUNT_PCT, Math.max(0, i.discountPct ?? 0)) : 0;
  const discounted = pct > 0 ? ceil(before * (1 - pct / 100)) : before;
  const suggested = Math.max(minimum, discounted);

  return {
    suggested,
    minimum,
    cost: Math.round(cost * 100) / 100,
    priceBeforeDiscount: before,
    discountPct: pct,
    discountAmount: before - suggested,
    discountLimited: pct > 0 && discounted < minimum,
    discountAvailable: available,
  };
}
