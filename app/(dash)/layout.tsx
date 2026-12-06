import type { Metadata } from 'next';
import { Shell } from '@/components/shell';

export const metadata: Metadata = { title: 'PathQoS console' };

export default function DashLayout({ children }: { children: React.ReactNode }) {
  return <Shell>{children}</Shell>;
}
