import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'PathQoS',
    short_name: 'PathQoS',
    description: 'Calls that never freeze on busy home broadband. Live console for the PathQoS controller.',
    id: '/dashboard',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    background_color: '#f2f2f5',
    theme_color: '#f2f2f5',
    icons: [
      { src: '/icons/icon-192.png?v=2', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png?v=2', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png?v=2', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Live console', url: '/dashboard' },
      { name: 'Experiments', url: '/experiments' },
      { name: 'Policy', url: '/policy' },
    ],
  };
}
