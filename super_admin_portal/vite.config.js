import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5200,       // Fixed port — avoids conflict with Flutter (5175) and client_portal (5173)
    strictPort: true, // Fail if port is already taken (don't silently pick another)
  },
})
