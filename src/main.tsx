import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { TaskProvider } from './lib/store';
import { FocusProvider } from './lib/focus-store';
import { ToastProvider } from './lib/toast';
import { SyncProvider } from './sync/SyncProvider';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const baseUrl = import.meta.env.BASE_URL;
    navigator.serviceWorker.register(`${baseUrl}sw.js`, { scope: baseUrl }).catch((error) => {
      console.error('Service worker registration failed:', error);
    });
  });
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found');

createRoot(rootElement).render(
  <StrictMode>
    <ToastProvider>
      <TaskProvider>
        <FocusProvider>
          <SyncProvider>
            <App />
          </SyncProvider>
        </FocusProvider>
      </TaskProvider>
    </ToastProvider>
  </StrictMode>,
);
