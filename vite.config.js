import { defineConfig } from 'vite';
import { cityPlugin } from './scripts/city-assets.js';

export default defineConfig({
  base: './',
  plugins: [cityPlugin()],
  optimizeDeps: { include: ['three/addons/libs/meshopt_decoder.module.js'] },
  build: {
    rollupOptions: { output: { manualChunks: { three: ['three'] } } },
    chunkSizeWarningLimit: 650,
  },
});
