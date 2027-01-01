import type { ReactNode } from 'react';
import { PurposeUIProvider } from '@ksojecki/purpose-ui/provider';
import { reactRouter } from '@ksojecki/purpose-ui/react-router';
import { tablerIcons } from '@ksojecki/purpose-ui/tabler-icons';

/**
 * Configures Purpose UI with the workspace's Tabler icon set and React Router integration.
 */
export function PlatformPurposeUIProvider({ children }: { children: ReactNode }) {
  return (
    <PurposeUIProvider icons={tablerIcons} router={reactRouter}>
      {children}
    </PurposeUIProvider>
  );
}
