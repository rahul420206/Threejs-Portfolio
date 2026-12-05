import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        // /api/ask (the optional AI assistant) is a Netlify Function. Plain `npm run dev` doesn't serve
        // it and the assistant falls back to on-page answers; run `npx netlify dev` to test it locally.
      },
      plugins: [react()],
      // No `define` for API keys: anything inlined here ships to every visitor's browser.
      // Secrets belong in Netlify environment variables, read by netlify/functions only.
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});