import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/Common/ErrorBoundary.tsx'
import { triggerSafeChunkReload } from './utils/lazyWithRetry.ts'

// Recover cleanly from stale hashed chunks after a new deployment (loop-guarded)
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault()
    triggerSafeChunkReload()
  })
}

// Register persistent Product Image Cache Service Worker (PWA & Mobile App ready)
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Service Worker registration is optional (e.g. non-HTTPS local LAN IP)
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
