import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/app/',
  plugins: [react(), tailwindcss()],
  server: {
    // the Card Conjurer cache and the config are written at run time: don't reload the page for them
    watch: { ignored: ['**/cc-cache/**', '**/config.json'] },
  },
});
