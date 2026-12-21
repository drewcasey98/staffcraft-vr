import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// WebXR only runs on HTTPS (or localhost). `npm run dev -- --mode https`
// serves a self-signed HTTPS dev server you can open from the headset on your LAN.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'https' ? [basicSsl()] : [],
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
}));
