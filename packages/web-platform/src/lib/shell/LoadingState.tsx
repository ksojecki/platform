import {
  LoadingState as PurposeLoadingState,
  type LoadingStateProps,
} from '@ksojecki/purpose-ui/feedback';
import { useTranslation } from 'react-i18next';

export function LoadingState({
  appearance,
  children,
  className,
  delayMs,
  label,
}: LoadingStateProps) {
  const { t } = useTranslation('common');

  return (
    <PurposeLoadingState
      appearance={appearance}
      className={className}
      delayMs={delayMs}
      label={label ?? t('loading')}
    >
      {children}
    </PurposeLoadingState>
  );
}
