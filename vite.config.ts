import path from 'path'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const isHttps = process.env.HTTPS === 'true' || process.env.VITE_HTTPS === 'true' || mode === 'https';
  const apiTarget = (
    env.SERVER_URL ||
    env.VITE_BACKEND_URL ||
    'https://yogeshwari-dairy-shop-inventory-system.onrender.com'
  ).replace(/\/$/, '')

  return {
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    plugins: [
      react(),
      ...(isHttps ? [basicSsl()] : []),
    ],
    build: {
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('react') || id.includes('react-dom')) return 'vendor-react';
              if (id.includes('recharts')) return 'vendor-charts';
              if (id.includes('@supabase')) return 'vendor-supabase';
              if (id.includes('jspdf')) return 'vendor-pdf';
              if (id.includes('tesseract.js')) return 'vendor-ocr';
              if (id.includes('@zxing')) return 'vendor-scanner';
            }
          },
        },
      },
    },
    server: {
      host: true, // Expose to local network (0.0.0.0) so mobile devices can connect
      port: 5173,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          secure: true,
          // Drop the browser Origin so the production allowlist does not
          // reject localhost. The shop session is sent as a Bearer token.
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq) => {
              proxyReq.removeHeader('origin')
            })
          },
        },
      },
    },
  };
})

