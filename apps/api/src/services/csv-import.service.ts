import { dayKey } from '../lib/dates';

export interface ParsedTrip {
  externalId: string | null;
  app: string | null;
  amount: number;
  km: number;
  minutes: number;
  startedAt: Date;
}

const ALIASES = {
  id: ['id', 'external_id', 'viagem', 'trip_id', 'codigo', 'código', 'id da viagem'],
  date: ['data', 'date', 'inicio', 'início', 'data/hora', 'data e hora', 'started_at', 'horario', 'horário'],
  amount: ['valor', 'amount', 'ganho', 'ganhos', 'total', 'valor liquido', 'valor líquido', 'pagamento', 'tarifa'],
  km: ['km', 'distancia', 'distância', 'distance', 'quilometros', 'quilômetros', 'distancia (km)', 'distância (km)'],
  minutes: ['minutos', 'minutes', 'duracao', 'duração', 'tempo', 'duracao (min)', 'duração (min)'],
  app: ['app', 'plataforma', 'servico', 'serviço'],
};

const norm = (s: string) => s.trim().toLowerCase().replace(/^﻿/, '');

/** CSV simples com aspas e separador ; ou , (detectado). */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      cur.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      cur.push(field);
      field = '';
      if (cur.some((x) => x.trim() !== '')) rows.push(cur);
      cur = [];
    } else field += c;
  }
  cur.push(field);
  if (cur.some((x) => x.trim() !== '')) rows.push(cur);
  return rows;
}

export function parseMoney(v: string): number {
  const s = v.replace(/[^\d,.-]/g, '');
  if (!s) return NaN;
  // 1.234,56 (BR) vs 1234.56 (US)
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  return Number(normalized);
}

export function parseDuration(v: string): number {
  const s = v.trim().toLowerCase();
  const hm = s.match(/^(\d+):(\d{2})(?::\d{2})?$/);
  if (hm) return Number(hm[1]) * 60 + Number(hm[2]);
  const h = s.match(/(\d+)\s*h/);
  const m = s.match(/(\d+)\s*m/);
  if (h || m) return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0);
  const n = parseMoney(s);
  return Number.isFinite(n) ? Math.round(n) : NaN;
}

export function parseDate(v: string): Date | null {
  const s = v.trim();
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (br) {
    const [, d, m, y, hh = '00', mm = '00', ss = '00'] = br;
    return new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}-03:00`);
  }
  const iso = new Date(s);
  return Number.isNaN(iso.getTime()) ? null : iso;
}

export function parseTripsCsv(text: string): { trips: ParsedTrip[]; errors: { line: number; reason: string }[]; header: string[] } {
  const rows = parseCsv(text);
  if (rows.length < 2) return { trips: [], errors: [{ line: 1, reason: 'Arquivo vazio ou sem linhas de dados.' }], header: [] };
  const header = rows[0].map(norm);
  const idx = (names: string[]) => header.findIndex((h) => names.includes(h));
  const col = {
    id: idx(ALIASES.id),
    date: idx(ALIASES.date),
    amount: idx(ALIASES.amount),
    km: idx(ALIASES.km),
    minutes: idx(ALIASES.minutes),
    app: idx(ALIASES.app),
  };
  const missing = (['date', 'amount', 'km', 'minutes'] as const).filter((k) => col[k] < 0);
  if (missing.length) {
    return { trips: [], errors: [{ line: 1, reason: `Colunas não reconhecidas: ${missing.join(', ')}` }], header };
  }
  const trips: ParsedTrip[] = [];
  const errors: { line: number; reason: string }[] = [];
  rows.slice(1).forEach((r, n) => {
    const line = n + 2;
    const startedAt = parseDate(r[col.date] ?? '');
    const amount = parseMoney(r[col.amount] ?? '');
    const km = parseMoney(r[col.km] ?? '');
    const minutes = parseDuration(r[col.minutes] ?? '');
    if (!startedAt) return errors.push({ line, reason: 'Data inválida' });
    if (!(amount >= 0)) return errors.push({ line, reason: 'Valor inválido' });
    if (!(km > 0)) return errors.push({ line, reason: 'Distância inválida' });
    if (!(minutes > 0)) return errors.push({ line, reason: 'Duração inválida' });
    trips.push({
      externalId: col.id >= 0 && r[col.id]?.trim() ? r[col.id].trim() : `${dayKey(startedAt)}T${startedAt.toISOString()}-${amount}-${km}`,
      app: col.app >= 0 ? r[col.app]?.trim().toUpperCase() || null : null,
      amount,
      km,
      minutes,
      startedAt,
    });
  });
  return { trips, errors, header };
}
