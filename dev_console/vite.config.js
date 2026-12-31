import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Standalone Novantix Developer Console.
// Runs on its own port so it never collides with the client-facing apps.
export default defineConfig({
  plugins: [react()],
  server: { port: 5199 },
});
