import type {
  AuthenticationMethodStatus,
  OAuthProviderType,
} from '@ksojecki/platform-shared/contracts';
import type { ReactNode } from 'react';

export type AccountPendingMethod = OAuthProviderType | null;

/**
 * Project account pages extend the shared shell with ordered content blocks.
 * A title opts the section into the shared title and controls layout.
 */
export interface AccountSection {
  content: ReactNode;
  description?: string;
  id: string;
  title?: string;
}

export interface AccountAuthenticationMethodsPanelProps {
  errorMessage: string | null;
  methods: AuthenticationMethodStatus[];
  onConnectProvider: (provider: OAuthProviderType) => Promise<void> | void;
  onDisconnectProvider: (provider: OAuthProviderType) => Promise<void> | void;
  onPasswordCancel: () => void;
  onPasswordSuccess: (message: string) => Promise<void> | void;
  onTogglePasswordForm: () => void;
  pendingMethod: AccountPendingMethod;
  showPasswordForm: boolean;
  successMessage: string | null;
}
