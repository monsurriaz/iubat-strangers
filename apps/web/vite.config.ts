import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const proxyTarget = process.env.VITE_API_PROXY_TARGET || 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/health': proxyTarget,
      '/auth': proxyTarget,
      '/me': proxyTarget,
      '/stats': proxyTarget,
      '/friends': proxyTarget,
      '/blocks': proxyTarget,
      '/reports': proxyTarget,
      '/feedback': proxyTarget,
      '/admin': proxyTarget,
      '/socket.io': {
        target: proxyTarget,
        ws: true,
      },
    },
  },
});
