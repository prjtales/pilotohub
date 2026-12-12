import { describe, expect, it } from 'vitest';
import { priceRide } from './private-ride';

const base = { costPerKm: 1, minPerKm: 1.8, minPerHour: 30 };

describe('priceRide', () => {
  it('nunca abaixo de R$ 10 e sempre inteiro', () => {
    const r = priceRide({ ...base, km: 1, minutes: 3 });
    expect(r.suggested).toBe(10);
    expect(r.minimum).toBe(10);
  });

  it('arredonda sempre para cima', () => {
    // 7,3 km * 1,8 = 13,14 → 14 ; piso 7,3*1,3=9,49 → mínimo 10
    const r = priceRide({ ...base, km: 7.3, minutes: 5 });
    expect(r.suggested).toBe(14);
    expect(Number.isInteger(r.suggested) && Number.isInteger(r.minimum)).toBe(true);
    // valor exato não sobe: 10 km * 1,8 = 18
    expect(priceRide({ ...base, km: 10, minutes: 20 }).suggested).toBe(18);
  });

  it('desconto só acima de 30 km e informado em %', () => {
    const none = priceRide({ ...base, km: 30, minutes: 40, discountPct: 20 });
    expect(none.discountAvailable).toBe(false);
    expect(none.discountPct).toBe(0);
    expect(none.suggested).toBe(54); // 30 * 1,8

    const d = priceRide({ ...base, km: 40, minutes: 50, discountPct: 10 });
    expect(d.priceBeforeDiscount).toBe(72); // 40 * 1,8
    expect(d.suggested).toBe(65); // 72 * 0,9 = 64,8 → 65
    expect(d.discountAmount).toBe(7);
    expect(d.discountPct).toBe(10);
  });

  it('desconto não leva abaixo do mínimo (custo + 30%)', () => {
    const r = priceRide({ costPerKm: 1.5, minPerKm: 1.8, minPerHour: 30, km: 40, minutes: 50, discountPct: 50 });
    // mínimo = 40*1,5*1,3 = 78 ; antes = 78 (piso > 72) ; 50% daria 39
    expect(r.minimum).toBe(78);
    expect(r.suggested).toBe(78);
    expect(r.discountLimited).toBe(true);
  });

  it('limita o desconto a 50%', () => {
    expect(priceRide({ ...base, km: 100, minutes: 90, discountPct: 90 }).discountPct).toBe(50);
  });
});
