import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// In development the React app runs on :5175 and the API on :5100.
// The proxy forwards /api and /site to the API, so the browser sees one origin
// and the auth cookie just works.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        // Split vendor code into stable chunks the browser can cache between deploys.
        // The Sandpack/CodeMirror chunks are only fetched by the lazy Builder and Preview pages.
        codeSplitting: {
          groups: [
            // Vite's preload helper goes here too, or it lands in a lazy chunk and drags
            // that chunk into the first page load.
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]|vite[\\/]preload-helper/,
            },
            { name: 'codemirror', test: /node_modules[\\/](@codemirror|@lezer)[\\/]/ },
            { name: 'sandpack', test: /node_modules[\\/]@codesandbox[\\/]sandpack-react[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5175,
    strictPort: true,
    proxy: {
      '/api': 'http://localhost:5100',
      '/site': 'http://localhost:5100',
    },
  },
});
