import { StrictMode, type ComponentType } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { createPlatformQueryClient } from '../query/createPlatformQueryClient';
import { PlatformPurposeUIProvider } from './PlatformPurposeUIProvider';

/**
 * Mounts the routed application in the browser, hydrating when the root
 * element already contains server-rendered markup. `basename` serves the app below a path such as `/ui/`.
 */
export function startClient(AppRoutes: ComponentType, options: { basename?: string } = {}) {
  const rootElement = document.getElementById('root');

  if (rootElement === null) {
    throw new Error('Missing #root element for client startup.');
  }

  const app = (
    <StrictMode>
      <PlatformPurposeUIProvider>
        <QueryClientProvider client={createPlatformQueryClient()}>
          <BrowserRouter basename={options.basename}>
            <AppRoutes />
          </BrowserRouter>
        </QueryClientProvider>
      </PlatformPurposeUIProvider>
    </StrictMode>
  );

  if (rootElement.hasChildNodes()) {
    hydrateRoot(rootElement, app);
    return;
  }

  createRoot(rootElement).render(app);
}
