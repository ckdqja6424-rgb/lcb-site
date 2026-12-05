import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const sharedProxy = {
  '/vworld-api': {
    target: 'https://api.vworld.kr',
    changeOrigin: true,
    secure: false,
    rewrite: (path: string) => path.replace(/^\/vworld-api/, ''),
  },
  '/overpass-api': {
    target: 'https://overpass-api.de',
    changeOrigin: true,
    secure: false,
    rewrite: (path: string) => path.replace(/^\/overpass-api/, ''),
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
    port: 5173,
    open: false,
    proxy: sharedProxy,
  },
  preview: {
    host: '0.0.0.0',
    allowedHosts: true,
    port: 5173,
    open: false,
    proxy: sharedProxy,
  },
});
