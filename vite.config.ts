import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('recharts') || id.includes('d3-')) return 'charts';
            if (id.includes('jspdf') || id.includes('html-to-image') || id.includes('excel-file') || id.includes('papaparse')) return 'export';
            if (id.includes('@supabase')) return 'supabase';
          }
        },
      },
    },
  },
});
