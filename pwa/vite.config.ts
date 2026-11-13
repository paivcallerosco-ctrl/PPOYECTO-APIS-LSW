import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// FIC: "npm run build" genera la PWA normal en dist/; "npm run build:html" genera UN solo
// archivo HTML autocontenido en dist-html/ (mismo código, para abrirlo sin servidor).
// En desarrollo, /api se redirige al backend (npm run dev en la raíz, puerto 3020): así no hay problemas de CORS.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const proxy = { '/api': { target: env.VITE_PROXY_API || 'http://localhost:3020', changeOrigin: true } };
  return {
    plugins: mode === 'html' ? [react(), viteSingleFile()] : [react()],
    build: { outDir: mode === 'html' ? 'dist-html' : 'dist' },
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy },
  };
});
