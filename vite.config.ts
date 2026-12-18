import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // GitHub Pages serves this repository under /ParkPredict/; keep local Vite at /.
  base: process.env.GITHUB_ACTIONS === 'true' ? '/ParkPredict/' : '/',
  server: {
    proxy: {
      '/api/': 'http://127.0.0.1:8000',
      '/ws/live': { target: 'ws://127.0.0.1:8000', ws: true },
    },
  },
  plugins: [react()],
});
