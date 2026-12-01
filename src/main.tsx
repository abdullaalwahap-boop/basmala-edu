import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary';
import { initClientMonitoring } from './utils/monitoring';
import { LegalPage } from './components/LegalPage';

initClientMonitoring();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    if (import.meta.env.PROD) {
      registerSW({ immediate: true });
    } else {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          regs.forEach((reg) => {
            reg.unregister().catch(() => {});
          });
        })
        .catch(() => {});
    }
  } catch {
    // ignore SW registration failure in restricted environments
  }
}

const legalPath = typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') : '';
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {legalPath === '/privacy' ? <LegalPage kind="privacy" /> : legalPath === '/terms' ? <LegalPage kind="terms" /> : <App />}
  </ErrorBoundary>
);
