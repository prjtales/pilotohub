// Brasil (sem horario de verao): UTC-3 fixo.
const TZ = 'America/Sao_Paulo';

export function dayKey(d: Date): string {
  return d.toLocaleDateString('en-CA', { timeZone: TZ }); // YYYY-MM-DD
}

export function startOfDay(ymd: string): Date {
  return new Date(`${ymd}T00:00:00-03:00`);
}

export function endOfDay(ymd: string): Date {
  return new Date(`${ymd}T23:59:59.999-03:00`);
}

export function todayKey(): string {
  return dayKey(new Date());
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00-03:00`);
  d.setUTCDate(d.getUTCDate() + n);
  return dayKey(d);
}

/** 0 = domingo ... 6 = sabado, no fuso de Sao Paulo */
export function weekday(ymd: string): number {
  return new Date(`${ymd}T12:00:00-03:00`).getUTCDay();
}

export function periodRange(period: 'day' | 'week' | 'month', ref = todayKey()): { from: string; to: string } {
  if (period === 'day') return { from: ref, to: ref };
  if (period === 'week') {
    const from = addDays(ref, -weekday(ref)); // domingo
    return { from, to: addDays(from, 6) };
  }
  const [y, m] = ref.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${y}-${String(m).padStart(2, '0')}-01`, to: `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}` };
}

export function daysBetween(from: string, to: string): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86400000) + 1;
}

/** periodo anterior de mesma duracao imediatamente antes de `from` */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const n = daysBetween(from, to);
  return { from: addDays(from, -n), to: addDays(from, -1) };
}
