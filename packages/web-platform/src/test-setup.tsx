import type * as TestingLibraryReact from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { vi } from 'vitest';
import { PlatformPurposeUIProvider } from './lib/entry/PlatformPurposeUIProvider';

vi.mock('@testing-library/react', async (importOriginal) => {
  const actual = await importOriginal<typeof TestingLibraryReact>();

  const render = (ui: ReactNode, options?: TestingLibraryReact.RenderOptions) => {
    const UserWrapper = options?.wrapper;

    const Wrapper: ComponentType<{ children: ReactNode }> = ({ children }) => (
      <PlatformPurposeUIProvider>
        {UserWrapper ? <UserWrapper>{children}</UserWrapper> : children}
      </PlatformPurposeUIProvider>
    );

    return actual.render(ui, { ...options, wrapper: Wrapper });
  };

  return { ...actual, render };
});
