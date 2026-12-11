import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    // Le site n'appelle que les routes publiques /api/v1/public/* de l'API.
    proxy: { '/api': 'http://localhost:3300' },
  },
});
