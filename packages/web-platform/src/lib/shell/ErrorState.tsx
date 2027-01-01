import {
  ErrorState as PurposeErrorState,
  type ErrorStateProps,
} from '@ksojecki/purpose-ui/feedback';
import { useTranslation } from 'react-i18next';

export function ErrorState({ className, message, onRetry, retrying, retryLabel }: ErrorStateProps) {
  const { t } = useTranslation('common');

  return (
    <PurposeErrorState
      className={className}
      message={message ?? t('loadError')}
      onRetry={onRetry}
      retrying={retrying}
      retryLabel={retryLabel ?? t('retry')}
    />
  );
}
