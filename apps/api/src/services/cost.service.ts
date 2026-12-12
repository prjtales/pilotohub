import { prisma, num } from '../lib/prisma';
import { AppError } from '../lib/errors';
import { COST_AGENT_SLUG, parseCostSuggestion, runAgent, type CostSuggestion } from './ai.service';

// Premissas de partida (editáveis no banco). Valores médios estimados para o mercado brasileiro —
// servem de base para a IA e como fallback sem IA; o motorista sempre revisa e confirma.
const CATEGORIES: Record<string, { kml: Record<string, number>; maint: number; tires: number; depr: number; ins: number; tax: number }> = {
  MINI: { kml: { FLEX: 11.5, GASOLINA: 12.5, ETANOL: 8.2, GNV: 14 }, maint: 0.1, tires: 0.04, depr: 0.12, ins: 300, tax: 90 },
  HATCH: { kml: { FLEX: 10.5, GASOLINA: 11.5, ETANOL: 7.5, GNV: 13 }, maint: 0.12, tires: 0.05, depr: 0.15, ins: 350, tax: 120 },
  SEDAN: { kml: { FLEX: 9.5, GASOLINA: 10.5, ETANOL: 6.8, GNV: 12 }, maint: 0.14, tires: 0.06, depr: 0.18, ins: 420, tax: 160 },
  SUV: { kml: { FLEX: 8.5, GASOLINA: 9.5, ETANOL: 6.1, GNV: 10.5 }, maint: 0.18, tires: 0.08, depr: 0.22, ins: 520, tax: 220 },
  PICKUP: { kml: { FLEX: 7.5, GASOLINA: 8.5, ETANOL: 5.4, DIESEL: 10 }, maint: 0.22, tires: 0.1, depr: 0.25, ins: 600, tax: 260 },
};

export async function ensureAssumptions(): Promise<void> {
  for (const [category, v] of Object.entries(CATEGORIES)) {
    for (const [fuelType, kml] of Object.entries(v.kml)) {
      await prisma.costAssumption.upsert({
        where: { category_fuelType: { category, fuelType } },
        create: {
          category,
          fuelType,
          kmPerLiter: kml,
          maintenancePerKm: v.maint,
          tiresPerKm: v.tires,
          depreciationPerKm: v.depr,
          insuranceMonthly: v.ins,
          taxMonthly: v.tax,
          note: 'Premissa de partida (média estimada); revise.',
        },
        update: {},
      });
    }
  }
}

export interface CostBreakdown {
  fuelPerKm: number;
  maintenancePerKm: number;
  fixedPerKm: number;
  depreciationPerKm: number;
  totalPerKm: number;
}

export interface CostInput {
  fuelPrice: number;
  kmPerLiter: number;
  maintenancePerKm: number; // manutenção + pneus
  depreciationPerKm: number;
  monthlyFixed: number; // seguro + impostos + custos fixos cadastrados
  monthlyKm: number;
  ownership: string;
}

const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

/** Cálculo puro do custo por km. Carro alugado não deprecia (o aluguel entra nos custos fixos). */
export function computeCostPerKm(i: CostInput): CostBreakdown {
  const fuelPerKm = i.kmPerLiter > 0 ? i.fuelPrice / i.kmPerLiter : 0;
  const fixedPerKm = i.monthlyKm > 0 ? i.monthlyFixed / i.monthlyKm : 0;
  const depreciationPerKm = i.ownership === 'ALUGADO' ? 0 : i.depreciationPerKm;
  const totalPerKm = fuelPerKm + i.maintenancePerKm + fixedPerKm + depreciationPerKm;
  return {
    fuelPerKm: r4(fuelPerKm),
    maintenancePerKm: r4(i.maintenancePerKm),
    fixedPerKm: r4(fixedPerKm),
    depreciationPerKm: r4(depreciationPerKm),
    totalPerKm: r4(totalPerKm),
  };
}

export async function suggestCost(tenantId: string, vehicleId: string) {
  const vehicle = await prisma.vehicle.findFirst({ where: { id: vehicleId, tenantId } });
  if (!vehicle) throw new AppError(404, 'NOT_FOUND', 'Veículo não encontrado.');
  const fuelPrice = num(vehicle.fuelPrice);
  if (!(fuelPrice > 0)) throw new AppError(400, 'FUEL_PRICE_REQUIRED', 'Informe o preço do combustível no veículo.');
  const monthlyKm = vehicle.monthlyKm ?? 4000;
  const category = vehicle.category ?? 'HATCH';
  const base = await prisma.costAssumption.findUnique({
    where: { category_fuelType: { category, fuelType: vehicle.fuelType === 'FLEX' ? 'FLEX' : vehicle.fuelType } },
  });
  if (!base) throw new AppError(400, 'NO_ASSUMPTION', 'Sem premissa para essa categoria/combustível.');

  const fixed = await prisma.fixedCost.findMany({ where: { tenantId, active: true, OR: [{ vehicleId }, { vehicleId: null }] } });
  const fixedSum = fixed.reduce((s, f) => s + num(f.monthlyAmount), 0);

  let source: 'AI' | 'ASSUMPTION' = 'ASSUMPTION';
  let s: CostSuggestion = {
    kmPerLiter: vehicle.kmPerLiter ? num(vehicle.kmPerLiter) : num(base.kmPerLiter),
    maintenancePerKm: num(base.maintenancePerKm),
    tiresPerKm: num(base.tiresPerKm),
    depreciationPerKm: num(base.depreciationPerKm),
    insuranceMonthly: num(base.insuranceMonthly),
    taxMonthly: num(base.taxMonthly),
    rationale: 'Premissas médias da categoria (sem IA). Ajuste conforme seu carro.',
  };

  try {
    const text = await runAgent(
      COST_AGENT_SLUG,
      JSON.stringify({
        veiculo: { marca: vehicle.brand, modelo: vehicle.model, ano: vehicle.year, categoria: category, combustivel: vehicle.fuelType, propriedade: vehicle.ownership, kmPorMes: monthlyKm },
        premissasReferencia: {
          kmPerLiter: num(base.kmPerLiter),
          maintenancePerKm: num(base.maintenancePerKm),
          tiresPerKm: num(base.tiresPerKm),
          depreciationPerKm: num(base.depreciationPerKm),
          insuranceMonthly: num(base.insuranceMonthly),
          taxMonthly: num(base.taxMonthly),
        },
      }),
    );
    const parsed = parseCostSuggestion(text);
    if (parsed) {
      s = parsed;
      source = 'AI';
    }
  } catch {
    // sem chave/IA indisponível: cai nas premissas pré-cadastradas
  }

  // seguro/IPVA do carro alugado são do locador
  const ownerFixed = vehicle.ownership === 'ALUGADO' ? 0 : s.insuranceMonthly + s.taxMonthly;
  const breakdown = computeCostPerKm({
    fuelPrice,
    kmPerLiter: s.kmPerLiter,
    maintenancePerKm: s.maintenancePerKm + s.tiresPerKm,
    depreciationPerKm: s.depreciationPerKm,
    monthlyFixed: ownerFixed + fixedSum,
    monthlyKm,
    ownership: vehicle.ownership,
  });
  return { origin: source, rationale: s.rationale, inputs: { ...s, fuelPrice, monthlyKm, fixedCostsMonthly: fixedSum }, ...breakdown };
}

export async function activeCostPerKm(tenantId: string): Promise<{ costPerKm: number; vehicleId: string | null; origin: string | null }> {
  const p = await prisma.vehicleCostProfile.findFirst({ where: { tenantId, active: true }, orderBy: { createdAt: 'desc' } });
  return p ? { costPerKm: num(p.totalPerKm), vehicleId: p.vehicleId, origin: p.origin } : { costPerKm: 0, vehicleId: null, origin: null };
}
