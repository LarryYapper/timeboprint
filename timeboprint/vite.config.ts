import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Must stay 'localhost' (not 127.0.0.1): the app keeps the Todoist token,
    // Google OAuth connection, and all data in localStorage, which is scoped per
    // origin. Google OAuth is also registered for the http://localhost:5173 origin.
    host: 'localhost',
    port: 5173,
    strictPort: true,
  },
})
