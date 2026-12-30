import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // Fixed port: the backend only accepts WebSockets from this origin.
  server: { port: 5173, strictPort: true },
})
