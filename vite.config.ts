import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/') && /\/(genlayer-js|viem|abitype|ox|@noble|@scure)\//.test(id)) return 'genlayer';
        },
      },
    },
  },
});
