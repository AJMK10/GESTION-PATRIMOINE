import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Même origine que le cookie de session du BFF (SameSite=Lax) : le navigateur ne parle qu'à Vite.
    proxy: {
      '/api': 'http://localhost:3300',
      '/auth': 'http://localhost:3300',
      '/sante': 'http://localhost:3300',
    },
  },
});
