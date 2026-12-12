import { PixQr } from '@/components/pix-qr';
import { brl, dateBR, dateTimeBR } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Fatura', robots: { index: false, follow: false } };

interface Pub {
  number: number; status: 'OPEN' | 'PAID' | 'CANCELED'; total: number; dueDate: string | null; paidAt: string | null; notes: string | null;
  issuer: string; customer: string; items: { date: string; km: number; minutes: number; amount: number }[]; pixPayload: string | null;
}

/** Página pública (sem login) aberta pelo link que o motorista envia ao cliente. */
export default async function FaturaPublica({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const api = process.env.API_URL || 'http://localhost:3251';
  let inv: Pub | null = null;
  try {
    const res = await fetch(`${api}/public/invoices/${encodeURIComponent(token)}`, { cache: 'no-store' });
    if (res.ok) inv = (await res.json()) as Pub;
  } catch {
    /* API indisponível */
  }

  return (
    <main className="halo grid min-h-screen place-items-center px-4 py-10">
      <div className="glass w-full max-w-md rounded-[24px] p-6">
        {!inv ? (
          <p className="text-center text-sm">Fatura não encontrada. Confira o link com quem enviou.</p>
        ) : (
          <>
            <div className="text-xs uppercase tracking-[0.08em] text-[var(--text-muted)]">Fatura #{inv.number} · {inv.issuer}</div>
            <h1 className="mb-1 mt-1 text-[22px]">Olá, {inv.customer}</h1>
            <div className="num mb-4 text-4xl text-[var(--text-primary)]">{brl(inv.total)}</div>
            {inv.dueDate && inv.status === 'OPEN' && <p className="mb-3 text-sm">Vencimento: {dateBR(inv.dueDate)}</p>}
            <div className="mb-4 max-h-48 overflow-y-auto text-sm">
              {inv.items.map((i, k) => (
                <div key={k} className="flex justify-between border-b border-[var(--border)] py-1.5">
                  <span>{dateTimeBR(i.date)} · {i.km.toLocaleString('pt-BR')} km</span>
                  <span className="num">{brl(i.amount)}</span>
                </div>
              ))}
            </div>
            {inv.notes && <p className="mb-4 text-sm">{inv.notes}</p>}
            {inv.status === 'OPEN' && inv.pixPayload && (
              <>
                <p className="mb-3 text-center text-sm">Pague com Pix: aponte a câmera do app do seu banco para o QR Code ou use o “copia e cola”.</p>
                <PixQr payload={inv.pixPayload} />
              </>
            )}
            {inv.status === 'PAID' && <p className="rounded-[12px] border border-[var(--success)] p-3 text-center text-sm text-[var(--success)]">Pago{inv.paidAt ? ` em ${dateBR(inv.paidAt)}` : ''}. Obrigado!</p>}
            {inv.status === 'CANCELED' && <p className="rounded-[12px] border border-[var(--border)] p-3 text-center text-sm">Esta fatura foi cancelada.</p>}
          </>
        )}
        <p className="mt-6 text-center text-xs text-[var(--text-muted)]">Um produto SynteraHub · PilotoHub</p>
      </div>
    </main>
  );
}
