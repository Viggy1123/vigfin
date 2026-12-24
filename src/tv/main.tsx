// TV build of Vigfin (served at /tv/). Same API layer as the web app, separate remote-first UI.
// Must stay runnable on Chromium 68 (LG 2020) and 69 (Samsung 2020): see vite.tv.config.ts.
import 'core-js/stable';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { reloadOnUpdate } from '../lib/appUpdate';
import { AuthProvider } from '../lib/auth';
import { retryQuery } from '../lib/retry';
import { applyTheme } from '../lib/theme';
import { App } from './App';
import { installKeys } from './keys';
import { rememberPlatform } from './platform';
// fixed weights: Chromium 68 spaces the variable font wrongly
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/bebas-neue/latin-400.css';
import './tv.css';

const qc = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, gcTime: 30 * 60_000, refetchOnWindowFocus: false, retry: retryQuery } },
});

rememberPlatform();
applyTheme();
reloadOnUpdate();
installKeys();

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={qc}>
    <BrowserRouter basename="/tv">
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </QueryClientProvider>,
);
