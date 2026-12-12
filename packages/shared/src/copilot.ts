/**
 * Logica do Copiloto: decide se uma corrida e Boa / Atencao / Ruim.
 * A MESMA regra esta implementada em Kotlin (apps/android) — mantenha as duas em sincronia
 * e os casos de teste (copilot.test.ts / RideEvaluatorTest.kt) identicos.
 */
export type Verdict = 'BOA' | 'ATENCAO' | 'RUIM';

export interface RideInput {
  amount: number; // valor oferecido (R$)
  km: number; // distancia total (embarque + corrida)
  minutes: number; // tempo total
}

export interface CopilotParams {
  costPerKm: number; // custo do carro por km (R$/km)
  minPerKm: number; // minimo desejado de ganho bruto por km
  minPerHour: number; // minimo desejado de ganho bruto por hora
  warnTolerancePct: number; // faixa de tolerancia abaixo do minimo que ainda e "atencao"
}

export interface RideEvaluation {
  verdict: Verdict;
  perKm: number;
  perHour: number;
  cost: number;
  profit: number;
  profitPct: number; // 0..100
  reasons: string[];
}

const round = (n: number, d = 2) => {
  const f = 10 ** d;
  return Math.round((n + Number.EPSILON) * f) / f;
};

export function evaluateRide(ride: RideInput, p: CopilotParams): RideEvaluation {
  if (!(ride.km > 0) || !(ride.minutes > 0) || !(ride.amount >= 0)) {
    return { verdict: 'RUIM', perKm: 0, perHour: 0, cost: 0, profit: 0, profitPct: 0, reasons: ['Dados da corrida invalidos'] };
  }
  const perKm = ride.amount / ride.km;
  const perHour = ride.amount / (ride.minutes / 60);
  const cost = ride.km * p.costPerKm;
  const profit = ride.amount - cost;
  const profitPct = ride.amount > 0 ? (profit / ride.amount) * 100 : 0;

  const tol = 1 - p.warnTolerancePct / 100;
  const level = (value: number, min: number): 'ok' | 'near' | 'bad' =>
    value >= min ? 'ok' : value >= min * tol ? 'near' : 'bad';
  const kmLevel = level(perKm, p.minPerKm);
  const hourLevel = level(perHour, p.minPerHour);

  const reasons: string[] = [];
  if (kmLevel !== 'ok') reasons.push(`Ganho por km abaixo do minimo (${p.minPerKm.toFixed(2)})`);
  if (hourLevel !== 'ok') reasons.push(`Ganho por hora abaixo do minimo (${p.minPerHour.toFixed(2)})`);
  if (profit <= 0) reasons.push('Nao cobre o custo do carro');

  let verdict: Verdict;
  if (profit <= 0) verdict = 'RUIM';
  else if (kmLevel === 'ok' && hourLevel === 'ok') verdict = 'BOA';
  else if (kmLevel === 'ok' || hourLevel === 'ok') verdict = 'ATENCAO';
  else if (kmLevel === 'near' && hourLevel === 'near') verdict = 'ATENCAO';
  else verdict = 'RUIM';

  if (verdict === 'BOA') reasons.push('Bate os seus minimos');

  return {
    verdict,
    perKm: round(perKm),
    perHour: round(perHour),
    cost: round(cost),
    profit: round(profit),
    profitPct: round(profitPct, 0),
    reasons,
  };
}
