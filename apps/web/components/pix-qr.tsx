'use client';

import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui';

/** QR Code do Pix (BR Code) + botão "copia e cola". O QR é gerado no navegador. */
export function PixQr({ payload, size = 240 }: { payload: string; size?: number }) {
  const [src, setSrc] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    // fundo branco fixo: leitores de QR precisam de contraste, mesmo no tema escuro
    QRCode.toDataURL(payload, { width: size * 2, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }).then(setSrc);
  }, [payload, size]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(payload);
    } catch {
      const t = document.createElement('textarea');
      t.value = payload;
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="flex flex-col items-center gap-3">
      {src ? <img src={src} alt="QR Code Pix" width={size} height={size} className="rounded-[12px]" /> : <div style={{ width: size, height: size }} />}
      <Button type="button" variant="ghost" onClick={copy}>{copied ? 'Copiado!' : 'Copiar Pix copia e cola'}</Button>
    </div>
  );
}
