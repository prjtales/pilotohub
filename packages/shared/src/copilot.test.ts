import { describe, expect, it } from 'vitest';
import { evaluateRide } from './copilot';

const params = { costPerKm: 0.95, minPerKm: 1.72, minPerHour: 34.43, warnTolerancePct: 15 };

describe('evaluateRide', () => {
  it('marca BOA quando bate os dois minimos (exemplo do DRIVH)', () => {
    const r = evaluateRide({ amount: 28.1, km: 9.2, minutes: 24 }, params);
    expect(r.verdict).toBe('BOA');
    expect(r.perKm).toBe(3.05);
    expect(r.perHour).toBe(70.25);
    expect(r.cost).toBe(8.74);
    expect(r.profit).toBe(19.36);
    expect(r.profitPct).toBe(69);
  });

  it('marca ATENCAO quando so um minimo e atendido', () => {
    // 10 km, 40 min, R$ 18 -> 1.80/km (ok), 27/h (<34.43 e < 34.43*0.85=29.27 => bad)
    const r = evaluateRide({ amount: 18, km: 10, minutes: 40 }, params);
    expect(r.verdict).toBe('ATENCAO');
  });

  it('marca ATENCAO quando os dois estao dentro da tolerancia', () => {
    // 10 km, 30 min, R$ 15 -> 1.5/km (>=1.462) near, 30/h (>=29.27) near
    const r = evaluateRide({ amount: 15, km: 10, minutes: 30 }, params);
    expect(r.verdict).toBe('ATENCAO');
  });

  it('marca RUIM quando abaixo dos dois minimos', () => {
    const r = evaluateRide({ amount: 10, km: 10, minutes: 40 }, params);
    expect(r.verdict).toBe('RUIM');
  });

  it('marca RUIM quando nao cobre o custo, mesmo com bom ganho por hora', () => {
    const r = evaluateRide({ amount: 9, km: 12, minutes: 5 }, params);
    expect(r.profit).toBeLessThan(0);
    expect(r.verdict).toBe('RUIM');
  });

  it('rejeita dados invalidos', () => {
    expect(evaluateRide({ amount: 10, km: 0, minutes: 10 }, params).verdict).toBe('RUIM');
    expect(evaluateRide({ amount: 10, km: 5, minutes: 0 }, params).verdict).toBe('RUIM');
  });
});
