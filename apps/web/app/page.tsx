import { redirect } from 'next/navigation';

// O middleware já redireciona "/" conforme a sessão; este fallback cobre o acesso direto.
export default function Home() {
  redirect('/dashboard');
}
