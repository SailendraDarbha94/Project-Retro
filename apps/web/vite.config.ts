import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The API and the game console (/play) are served by apps/server on port 4000.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:4000',
      '/play': 'http://localhost:4000',
    },
  },
});
