import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // Works on Chrome/Edge 80+, Firefox 78+, Safari & iOS 14.5+, and Android WebView 80+.
    target: ['es2020', 'chrome80', 'edge88', 'firefox78', 'safari14.1', 'ios14.5'],
    cssTarget: ['chrome80', 'edge88', 'firefox78', 'safari14.1', 'ios14.5'],
  },
  server: {
    port: 5173,
    // In development, forward API calls to the Node server.
    proxy: { '/api': 'http://localhost:4000' },
  },
});
