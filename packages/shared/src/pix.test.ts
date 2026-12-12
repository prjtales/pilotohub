import { describe, expect, it } from 'vitest';
import { buildPixPayload, crc16, normalizePixKey, pixText } from './pix';

describe('pix', () => {
  it('crc16 CCITT-FALSE confere com o vetor padrão', () => {
    expect(crc16('123456789')).toBe('29B1');
  });

  it('normaliza chaves', () => {
    expect(normalizePixKey('Fulano@Email.com')).toBe('fulano@email.com');
    expect(normalizePixKey('123.456.789-09')).toBe('12345678909');
    expect(normalizePixKey('(11) 98888-7777')).toBe('+5511988887777');
    expect(normalizePixKey('+55 11 98888-7777')).toBe('+5511988887777');
    expect(normalizePixKey('123E4567-E89B-12D3-A456-426614174000')).toBe('123e4567-e89b-12d3-a456-426614174000');
  });

  it('remove acentos e limita tamanho', () => {
    expect(pixText('José da Conceição', 25)).toBe('Jose da Conceicao');
    expect(pixText('São José dos Pinhais do Sul', 15)).toHaveLength(15);
  });

  it('monta o payload com valor, txid e CRC válido', () => {
    const p = buildPixPayload({ key: 'fulano@email.com', name: 'Fulano de Tal', city: 'Sao Paulo', amount: 45.9, txid: 'PH000012' });
    expect(p.startsWith('000201010212')).toBe(true);
    expect(p).toContain('0014br.gov.bcb.pix0116fulano@email.com');
    expect(p).toContain('540545.90');
    expect(p).toContain('5802BR');
    expect(p).toContain('5913Fulano de Tal');
    expect(p).toContain('6009Sao Paulo');
    expect(p).toContain('0508PH000012');
    // CRC calculado sobre tudo antes dos 4 últimos caracteres
    expect(p.slice(-4)).toBe(crc16(p.slice(0, -4)));
  });

  it('sem valor omite o campo 54', () => {
    const p = buildPixPayload({ key: '12345678909', name: 'A', city: 'B' });
    expect(p).not.toContain('5404');
    expect(p).toContain('0503***');
  });
});
