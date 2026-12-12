import { addDays, dayKey, daysBetween, endOfDay, previousRange, startOfDay, todayKey, weekday } from '../lib/dates';
import { prisma, num } from '../lib/prisma';

export interface MetricsInput {
  from: string; // YYYY-MM-DD (fuso BR)
  to: string;
  today?: string;
  trips: { app: string; amount: number; km: number; minutes: number; startedAt: Date }[];
  incomes: { amount: number; date: Date; app?: string | null }[];
  expenses: { amount: number; date: Date; category: string }[];
  shifts: { startedAt: Date; endedAt: Date | null; km: number }[];
  fixedMonthlyTotal: number;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const div = (a: number, b: number) => (b > 0 ? a / b : 0);

/** Calculo puro (testavel) de todas as metricas do periodo. */
export function computeSummary(i: MetricsInput) {
  const today = i.today ?? todayKey();
  const nDays = daysBetween(i.from, i.to);
  const days: string[] = [];
  for (let k = 0; k < nDays; k++) days.push(addDays(i.from, k));

  const day = new Map(
    days.map((d) => [d, { gross: 0, expenses: 0, tripKm: 0, tripMin: 0, shiftKm: 0, shiftHours: 0 }]),
  );
  const byApp = new Map<string, { gross: number; trips: number; km: number }>();
  const byCat = new Map<string, number>();

  for (const t of i.trips) {
    const d = day.get(dayKey(t.startedAt));
    if (!d) continue;
    d.gross += t.amount;
    d.tripKm += t.km;
    d.tripMin += t.minutes;
    const a = byApp.get(t.app) ?? { gross: 0, trips: 0, km: 0 };
    a.gross += t.amount;
    a.trips += 1;
    a.km += t.km;
    byApp.set(t.app, a);
  }
  for (const inc of i.incomes) {
    const d = day.get(dayKey(inc.date));
    if (!d) continue;
    d.gross += inc.amount;
    if (inc.app) {
      const a = byApp.get(inc.app) ?? { gross: 0, trips: 0, km: 0 };
      a.gross += inc.amount;
      byApp.set(inc.app, a);
    }
  }
  for (const e of i.expenses) {
    const d = day.get(dayKey(e.date));
    if (!d) continue;
    d.expenses += e.amount;
    byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amount);
  }
  for (const s of i.shifts) {
    const d = day.get(dayKey(s.startedAt));
    if (!d) continue;
    d.shiftKm += s.km;
    if (s.endedAt) d.shiftHours += Math.max(0, (s.endedAt.getTime() - s.startedAt.getTime()) / 3600000);
  }

  // custos fixos rateados por dia (ate hoje, para nao diluir contra dias futuros)
  const fixedPerDay = i.fixedMonthlyTotal / 30;
  let fixedTotal = 0;
  for (const d of days) {
    if (d <= today) {
      day.get(d)!.expenses += fixedPerDay;
      fixedTotal += fixedPerDay;
    }
  }
  if (fixedTotal > 0) byCat.set('Custos fixos', (byCat.get('Custos fixos') ?? 0) + fixedTotal);

  // valores brutos (sem arredondar) para os totais; arredonda só na saída
  const raw = days.map((date) => {
    const d = day.get(date)!;
    const km = d.shiftKm > 0 ? d.shiftKm : d.tripKm;
    const hours = d.shiftHours > 0 ? d.shiftHours : d.tripMin / 60;
    return { date, gross: d.gross, expenses: d.expenses, km, hours, net: d.gross - d.expenses };
  });
  const daily = raw.map((d) => ({
    date: d.date,
    gross: r2(d.gross),
    expenses: r2(d.expenses),
    net: r2(d.net),
    km: r2(d.km),
    hours: r2(d.hours),
    grossPerKm: r2(div(d.gross, d.km)),
    netPerKm: r2(div(d.net, d.km)),
  }));

  const gross = raw.reduce((s, d) => s + d.gross, 0);
  const expenses = raw.reduce((s, d) => s + d.expenses, 0);
  const km = raw.reduce((s, d) => s + d.km, 0);
  const hours = raw.reduce((s, d) => s + d.hours, 0);
  const net = gross - expenses;
  const tripCount = i.trips.filter((t) => day.has(dayKey(t.startedAt))).length;
  const tripGross = i.trips.reduce((s, t) => s + (day.has(dayKey(t.startedAt)) ? t.amount : 0), 0);

  const activeDays = daily.filter((d) => d.km > 0);
  const avg = (xs: number[]) => (xs.length ? r2(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);

  // media de liquido por dia da semana (so dias com movimento)
  const wk: Record<number, number[]> = {};
  for (const d of daily) if (d.gross > 0) (wk[weekday(d.date)] ??= []).push(d.net);
  const weekdayNet = [0, 1, 2, 3, 4, 5, 6].map((w) => ({ weekday: w, avgNet: avg(wk[w] ?? []) }));
  const bestDay = [...daily].filter((d) => d.gross > 0).sort((a, b) => b.net - a.net)[0] ?? null;

  return {
    period: { from: i.from, to: i.to, days: nDays },
    gross: r2(gross),
    expenses: r2(expenses),
    net: r2(net),
    km: r2(km),
    hours: r2(hours),
    trips: tripCount,
    avgTicket: r2(div(tripGross, tripCount)),
    grossPerKm: r2(div(gross, km)),
    netPerKm: r2(div(net, km)),
    grossPerHour: r2(div(gross, hours)),
    netPerHour: r2(div(net, hours)),
    margin: r2(div(net, gross) * 100),
    avgDailyGrossPerKm: avg(activeDays.map((d) => d.grossPerKm)),
    avgDailyNetPerKm: avg(activeDays.map((d) => d.netPerKm)),
    expensesByCategory: [...byCat.entries()]
      .map(([category, amount]) => ({ category, amount: r2(amount) }))
      .sort((a, b) => b.amount - a.amount),
    byApp: [...byApp.entries()]
      .map(([app, a]) => ({ app, gross: r2(a.gross), trips: a.trips, km: r2(a.km), perKm: r2(div(a.gross, a.km)) }))
      .sort((a, b) => b.gross - a.gross),
    daily,
    weekdayNet,
    bestDay,
  };
}

export type Summary = ReturnType<typeof computeSummary>;

/** Carrega os dados do tenant (SEMPRE filtrando por tenantId) e calcula o resumo. */
export async function loadSummary(tenantId: string, from: string, to: string): Promise<Summary> {
  const range = { gte: startOfDay(from), lte: endOfDay(to) };
  const [trips, txs, fuel, maint, shifts, fixed, cats] = await Promise.all([
    prisma.trip.findMany({ where: { tenantId, startedAt: range } }),
    prisma.transaction.findMany({ where: { tenantId, date: range } }),
    prisma.fuelEntry.findMany({ where: { tenantId, date: range } }),
    prisma.maintenanceEntry.findMany({ where: { tenantId, date: range } }),
    prisma.shift.findMany({ where: { tenantId, startedAt: range } }),
    prisma.fixedCost.findMany({ where: { tenantId, active: true } }),
    prisma.category.findMany({ where: { tenantId } }),
  ]);
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  return computeSummary({
    from,
    to,
    trips: trips.map((t) => ({ app: t.app, amount: num(t.amount), km: num(t.km), minutes: t.minutes, startedAt: t.startedAt })),
    incomes: txs.filter((t) => t.kind === 'INCOME').map((t) => ({ amount: num(t.amount), date: t.date, app: t.app })),
    expenses: [
      ...txs
        .filter((t) => t.kind === 'EXPENSE')
        .map((t) => ({ amount: num(t.amount), date: t.date, category: (t.categoryId && catName.get(t.categoryId)) || 'Outros' })),
      ...fuel.map((f) => ({ amount: num(f.total), date: f.date, category: 'Combustível' })),
      ...maint.map((m) => ({ amount: num(m.amount), date: m.date, category: 'Manutenção' })),
    ],
    shifts: shifts.map((s) => ({ startedAt: s.startedAt, endedAt: s.endedAt, km: num(s.km) })),
    fixedMonthlyTotal: fixed.reduce((s, f) => s + num(f.monthlyAmount), 0),
  });
}

export async function loadComparison(tenantId: string, from: string, to: string) {
  const prev = previousRange(from, to);
  const [current, previous] = await Promise.all([loadSummary(tenantId, from, to), loadSummary(tenantId, prev.from, prev.to)]);
  const pct = (a: number, b: number) => (b !== 0 ? Math.round(((a - b) / Math.abs(b)) * 100) : null);
  return {
    current,
    previous,
    delta: {
      net: pct(current.net, previous.net),
      gross: pct(current.gross, previous.gross),
      netPerHour: pct(current.netPerHour, previous.netPerHour),
      netPerKm: pct(current.netPerKm, previous.netPerKm),
    },
  };
}
