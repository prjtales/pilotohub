import { describe, expect, it } from 'vitest';
import { computeSummary } from '../services/metrics.service';
import { computeCostPerKm } from '../services/cost.service';
import { parseCostSuggestion } from '../services/ai.service';
import { parseCsv, parseDate, parseDuration, parseMoney } from '../services/csv-import.service';
import { buildInsights } from '../routes/business/insights';
import { addDays, daysBetween, periodRange, previousRange, weekday } from '../lib/dates';

describe('datas (fuso BR)', () => {
  it('semana começa no domingo; mês vai do 1º ao último dia', () => {
    expect(weekday('2026-12-11')).toBe(5); // sexta
    expect(periodRange('week', '2026-12-11')).toEqual({ from: '2026-12-06', to: '2026-12-12' });
    expect(periodRange('month', '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(31);
    expect(previousRange('2026-12-08', '2026-12-14')).toEqual({ from: '2026-12-01', to: '2026-12-07' });
  });
});

describe('computeSummary', () => {
  const at = (ymd: string, h = 12) => new Date(`${ymd}T${String(h).padStart(2, '0')}:00:00-03:00`);

  it('prefere km/horas da jornada quando existem; senão usa as corridas', () => {
    const s = computeSummary({
      from: '2026-12-01',
      to: '2026-12-02',
      today: '2026-12-02',
      trips: [
        { app: 'UBER', amount: 100, km: 30, minutes: 60, startedAt: at('2026-12-01') },
        { app: 'UBER', amount: 50, km: 20, minutes: 30, startedAt: at('2026-12-02') },
      ],
      incomes: [],
      expenses: [{ amount: 20, date: at('2026-12-01'), category: 'Combustível' }],
      shifts: [{ startedAt: at('2026-12-01', 8), endedAt: at('2026-12-01', 12), km: 50 }], // 4h, 50km
      fixedMonthlyTotal: 0,
    });
    const d1 = s.daily[0];
    expect(d1.km).toBe(50); // jornada vence
    expect(d1.hours).toBe(4);
    expect(d1.grossPerKm).toBe(2);
    expect(d1.netPerKm).toBe(1.6);
    expect(s.daily[1].km).toBe(20); // sem jornada: soma das corridas
    expect(s.daily[1].hours).toBe(0.5);
    expect(s.gross).toBe(150);
    expect(s.net).toBe(130);
    expect(s.km).toBe(70);
    expect(s.avgDailyGrossPerKm).toBe(2.25); // média de (2 e 2,5)
  });

  it('custos fixos só ratem até hoje e dias sem movimento não entram na média por km', () => {
    const s = computeSummary({ from: '2026-12-01', to: '2026-12-31', today: '2026-12-10', trips: [], incomes: [], expenses: [], shifts: [], fixedMonthlyTotal: 300 });
    expect(s.expenses).toBe(100); // 10 dias x R$10
    expect(s.avgDailyGrossPerKm).toBe(0);
    expect(s.grossPerKm).toBe(0); // sem divisão por zero
    expect(s.bestDay).toBeNull();
  });

  it('média de líquido por dia da semana e melhor dia', () => {
    const s = computeSummary({
      from: '2026-12-06',
      to: '2026-12-12',
      today: '2026-12-12',
      trips: [
        { app: 'UBER', amount: 300, km: 100, minutes: 300, startedAt: at('2026-12-12') }, // sábado
        { app: 'UBER', amount: 100, km: 50, minutes: 120, startedAt: at('2026-12-07') }, // segunda
      ],
      incomes: [],
      expenses: [],
      shifts: [],
      fixedMonthlyTotal: 0,
    });
    expect(s.bestDay?.date).toBe('2026-12-12');
    expect(s.weekdayNet[6].avgNet).toBe(300);
    expect(s.weekdayNet[1].avgNet).toBe(100);
    const ins = buildInsights(s, { ...s, net: 0 });
    expect(ins.find((i) => i.kind === 'weekday')?.title).toContain('Sábado');
  });
});

describe('computeCostPerKm', () => {
  it('soma combustível + manutenção + fixos por km + depreciação', () => {
    const c = computeCostPerKm({ fuelPrice: 6, kmPerLiter: 10, maintenancePerKm: 0.2, depreciationPerKm: 0.15, monthlyFixed: 800, monthlyKm: 4000, ownership: 'PROPRIO' });
    expect(c).toEqual({ fuelPerKm: 0.6, maintenancePerKm: 0.2, fixedPerKm: 0.2, depreciationPerKm: 0.15, totalPerKm: 1.15 });
  });
  it('carro alugado não deprecia', () => {
    const c = computeCostPerKm({ fuelPrice: 6, kmPerLiter: 10, maintenancePerKm: 0.2, depreciationPerKm: 0.15, monthlyFixed: 1600, monthlyKm: 4000, ownership: 'ALUGADO' });
    expect(c.depreciationPerKm).toBe(0);
    expect(c.totalPerKm).toBe(1.2);
  });
});

describe('parseCostSuggestion (saída da IA é não confiável)', () => {
  const ok = { kmPerLiter: 11, maintenancePerKm: 0.12, tiresPerKm: 0.05, depreciationPerKm: 0.15, insuranceMonthly: 350, taxMonthly: 120, rationale: 'ok' };
  it('aceita JSON válido, mesmo cercado de texto', () => {
    expect(parseCostSuggestion(`Aqui está:\n${JSON.stringify(ok)}\nObrigado`)?.kmPerLiter).toBe(11);
  });
  it('rejeita valores fora da faixa de sanidade, JSON quebrado e texto livre', () => {
    expect(parseCostSuggestion(JSON.stringify({ ...ok, kmPerLiter: 250 }))).toBeNull();
    expect(parseCostSuggestion(JSON.stringify({ ...ok, maintenancePerKm: -1 }))).toBeNull();
    expect(parseCostSuggestion('{quebrado')).toBeNull();
    expect(parseCostSuggestion('sem json')).toBeNull();
  });
});

describe('parser de CSV', () => {
  it('detecta separador, aspas e formatos BR', () => {
    expect(parseCsv('a;b\n"x;y";2')).toEqual([['a', 'b'], ['x;y', '2']]);
    expect(parseCsv('a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseMoney('R$ 1.234,56')).toBe(1234.56);
    expect(parseMoney('28.10')).toBe(28.1);
    expect(parseDuration('1h 5m')).toBe(65);
    expect(parseDuration('00:35')).toBe(35);
    expect(parseDuration('24 min')).toBe(24);
    expect(parseDate('10/12/2026 08:30')?.toISOString()).toBe('2026-12-10T11:30:00.000Z');
    expect(parseDate('lixo')).toBeNull();
  });
});
