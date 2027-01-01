import { StrictMode, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { PlatformPurposeUIProvider } from './lib/entry/PlatformPurposeUIProvider';
import { createPlatformQueryClient } from './lib/query/createPlatformQueryClient';

/**
 * Renders the routed application to an HTML string for the requested URL.
 *
 * This server-only entry lives behind the `@ksojecki/platform-web-platform/server`
 * subpath so importing it never pulls `react-dom/server` into a client bundle.
 */
export function renderApp(
  url: string,
  AppRoutes: ComponentType,
  options: { basename?: string } = {},
): string {
  return renderToString(
    <StrictMode>
      <PlatformPurposeUIProvider>
        <QueryClientProvider client={createPlatformQueryClient()}>
          <StaticRouter basename={options.basename} location={url}>
            <AppRoutes />
          </StaticRouter>
        </QueryClientProvider>
      </PlatformPurposeUIProvider>
    </StrictMode>,
  );
}
