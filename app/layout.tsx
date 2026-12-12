import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: 'PathQoS: calls that never freeze on busy home broadband',
  description: 'Intent-aware, self-verifying adaptive QoS controller for home broadband.',
  applicationName: 'PathQoS',
  icons: { icon: '/icons/icon-192.png?v=2', apple: '/icons/apple-touch-icon.png?v=2' },
  appleWebApp: { capable: true, title: 'PathQoS', statusBarStyle: 'default' },
};

export const viewport: Viewport = { themeColor: '#f2f2f5' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      {/* Next streams metadata into <body>; browsers only read the install manifest from <head>. */}
      <head>
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png?v=2" />
        <meta name="theme-color" content="#f2f2f5" />
      </head>
      <body className="min-h-screen antialiased" suppressHydrationWarning>{children}</body>
    </html>
  );
}
