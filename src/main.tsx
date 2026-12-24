import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { reloadOnUpdate } from './lib/appUpdate';
import { AuthProvider } from './lib/auth';
import { installSpatialNav } from './lib/spatialNav';
import { retryQuery } from './lib/retry';
import { applyTheme } from './lib/theme';
import '@fontsource-variable/inter/wght.css';
import '@fontsource/bebas-neue/latin-400.css';
import './styles.css';

const qc = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, gcTime: 30 * 60_000, refetchOnWindowFocus: false, retry: retryQuery },
  },
});

applyTheme();
reloadOnUpdate();
installSpatialNav();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
