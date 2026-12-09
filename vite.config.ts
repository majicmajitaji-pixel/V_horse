import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative base './' ensures assets (including public/avatar/*.png) resolve cleanly
// on GitHub Pages subpaths (/V_horse/), root domains, and local dev/preview.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    proxy: {
      '/aivis-api': {
        target: 'http://127.0.0.1:10101',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/aivis-api/, ''),
      },
    },
  },
});
