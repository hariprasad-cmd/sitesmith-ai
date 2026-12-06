import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// In development the React app runs on :5175 and the API on :5100.
// The proxy forwards /api and /site to the API, so the browser sees one origin
// and the auth cookie just works.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5175,
    strictPort: true,
    proxy: {
      '/api': 'http://localhost:5100',
      '/site': 'http://localhost:5100',
    },
  },
});
