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
  build: {
    chunkSizeWarningLimit: 950,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'vendor-three';
          if (id.includes('node_modules/rhino3dm')) return 'vendor-rhino3dm';
          if (id.includes('node_modules/jspdf') || id.includes('node_modules/html2canvas'))
            return 'vendor-pdf';
          if (id.includes('node_modules/ol')) return 'vendor-openlayers';
          if (id.includes('node_modules/fabric')) return 'vendor-fabric';
          if (id.includes('node_modules/jszip')) return 'vendor-jszip';
          return undefined;
        },
      },
    },
  },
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
