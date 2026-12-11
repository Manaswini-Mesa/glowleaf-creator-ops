import { redirect } from 'next/navigation';
import { authMode, demoCredentials } from '@/lib/auth';
import { LoginForm } from './form';

export const dynamic = 'force-dynamic';

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next = '/' } = await searchParams;
  if (authMode() === 'open' && !demoCredentials()) redirect('/');
  return (
    <main className="grid min-h-screen place-items-center bg-bg p-4">
      <LoginForm mode={authMode()} next={next} demo={demoCredentials()} />
    </main>
  );
}
