import type { Metadata } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-jakarta', weight: ['400', '500', '600', '700'] });

export const metadata: Metadata = {
  title: 'Glowleaf Creator Ops',
  description: 'Creator outreach, fee negotiation and escalation for Glowleaf campaigns.',
};

// Dark is the default; the toggle stores the choice locally. Runs before paint to avoid a flash.
const themeScript = `try{var t=localStorage.getItem('glowleaf-theme');if(t!=='light')document.documentElement.classList.add('dark')}catch(e){document.documentElement.classList.add('dark')}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={jakarta.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
