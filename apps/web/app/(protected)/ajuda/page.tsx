'use client';

import { useState } from 'react';
import { Button, Field, Input, Notice, PageHeader, Panel, Textarea } from '@/components/ui';
import { errorText, useSend } from '@/hooks/use-api';

const FAQ = [
  ['Como o custo por km é calculado?', 'Soma combustível (preço ÷ km/l), manutenção e pneus por km, custos fixos rateados pelos km do mês e depreciação. Em “Veículo e custos” você pede uma sugestão por IA, revisa e confirma.'],
  ['O que é bruto e líquido por km?', 'Bruto = ganhos ÷ km rodados. Líquido = (ganhos − gastos) ÷ km. Os gastos incluem combustível, manutenção, lançamentos e custos fixos rateados.'],
  ['Como o Copiloto decide Boa, Atenção ou Ruim?', 'Compara o ganho por km e por hora da oferta com os seus mínimos e desconta o custo do carro. Boa: bate os dois mínimos. Atenção: bate um ou fica dentro da tolerância. Ruim: abaixo dos dois ou sem lucro.'],
  ['Posso trazer minhas corridas da Uber?', 'Importe o extrato em CSV em “Corridas”. Uma conexão automática depende de acesso da Uber à API de motoristas, que é restrito.'],
  ['Meu e-mail ou CPF pode ser alterado?', 'Não. Eles identificam a conta e a cobrança. Se precisar mudar, fale com o suporte.'],
];

export default function AjudaPage() {
  const [f, setF] = useState({ subject: '', message: '' });
  const send = useSend('POST', '/support');
  return (
    <>
      <PageHeader kicker="Ajuda" title="Manual, FAQ e suporte" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <h2 className="mb-3 text-base">Perguntas frequentes</h2>
          <div className="space-y-2">
            {FAQ.map(([q, a]) => (
              <details key={q} className="rounded-[12px] border border-[var(--border)] px-4 py-2">
                <summary className="min-h-9 cursor-pointer text-sm font-medium text-[var(--text-primary)]">{q}</summary>
                <p className="pb-2 pt-1 text-sm">{a}</p>
              </details>
            ))}
          </div>
        </Panel>
        <Panel>
          <h2 className="mb-3 text-base">Falar com o suporte</h2>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send.mutate(f as never, { onSuccess: () => setF({ subject: '', message: '' }) }); }}>
            <Field label="Assunto"><Input required minLength={3} maxLength={150} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
            <Field label="Mensagem"><Textarea required minLength={10} maxLength={4000} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
            {send.error && <Notice tone="danger">{errorText(send.error)}</Notice>}
            {send.isSuccess && <Notice tone="success">Mensagem enviada. Responderemos pelo seu e-mail.</Notice>}
            <Button type="submit" disabled={send.isPending}>{send.isPending ? 'Enviando…' : 'Enviar'}</Button>
          </form>
        </Panel>
      </div>
    </>
  );
}
