/**
 * Pix "copia e cola" estático (BR Code / EMV-MPM, padrão do Banco Central).
 * Gerado localmente a partir da chave Pix do motorista: nenhum dinheiro passa pelo PilotoHub e
 * não há confirmação automática de pagamento (o motorista marca a fatura como paga).
 */
export interface PixInput {
  key: string; // chave Pix (CPF/CNPJ, e-mail, telefone +55..., ou aleatória)
  name: string; // nome do recebedor (até 25 caracteres, sem acentos)
  city: string; // cidade (até 15 caracteres, sem acentos)
  amount?: number; // valor em R$ (opcional)
  txid?: string; // identificador (A-Z a-z 0-9, até 25); padrão "***"
  description?: string; // mensagem ao pagador (curta)
}

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** Remove acentos/símbolos e limita o tamanho (o BR Code só aceita ASCII imprimível). */
export function pixText(s: string, max: number): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 .\-_/]/g, '')
    .trim()
    .slice(0, max);
}

/** CRC16/CCITT-FALSE (poly 0x1021, init 0xFFFF) exigido pelo BR Code. */
export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function normalizePixKey(key: string): string {
  const k = key.trim();
  if (k.includes('@')) return k.toLowerCase(); // e-mail
  if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(k)) return k.toLowerCase(); // chave aleatória
  const digits = k.replace(/\D/g, '');
  if (k.startsWith('+')) return '+' + digits; // telefone internacional
  if (/^\(\d{2}\)/.test(k)) return '+55' + digits; // telefone com máscara (DDD)
  return digits || k; // CPF/CNPJ (ou telefone só com dígitos: informe com +55)
}

export function buildPixPayload(i: PixInput): string {
  const key = normalizePixKey(i.key);
  if (!key) throw new Error('Chave Pix ausente');
  const merchant = tlv('00', 'br.gov.bcb.pix') + tlv('01', key) + (i.description ? tlv('02', pixText(i.description, 40)) : '');
  const txid = (i.txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const amount = i.amount !== undefined && i.amount > 0 ? tlv('54', i.amount.toFixed(2)) : '';
  const body =
    tlv('00', '01') +
    tlv('01', '12') + // 12 = QR reutilizável/estático
    tlv('26', merchant) +
    tlv('52', '0000') +
    tlv('53', '986') +
    amount +
    tlv('58', 'BR') +
    tlv('59', pixText(i.name, 25) || 'RECEBEDOR') +
    tlv('60', pixText(i.city, 15) || 'BRASIL') +
    tlv('62', tlv('05', txid)) +
    '6304';
  return body + crc16(body);
}
