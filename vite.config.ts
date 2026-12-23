import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: true, port: 5173 }, // reachable from phones and tablets on the same Wi-Fi
  preview: { host: true, port: 4173 },
  build: {
    target: 'es2020',
    assetsInlineLimit: 0, // keep the logo images as cached files
    chunkSizeWarningLimit: 700, // three.js
  },
});
