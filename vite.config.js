import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'docs', emptyOutDir: true, copyPublicDir: true,
    rollupOptions: { input: { main: 'index.html', class: 'class/index.html' } }
  }
});
