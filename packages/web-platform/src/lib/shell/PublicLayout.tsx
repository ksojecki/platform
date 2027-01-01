import { useEffect } from 'react';
import {
  PublicLayout as UiPublicLayout,
  type PublicLayoutProps,
} from '@ksojecki/purpose-ui/layout';
import { useFooterBuildProps } from '../changelog/footerBuildProps';
import { useAppLocale } from '../i18n/useAppLocale';

/** The purpose-ui `PublicLayout` that also sets `<html lang>` to the app locale. */
export function PublicLayout(props: PublicLayoutProps) {
  const locale = useAppLocale();

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const footer = useFooterBuildProps({
    footerLinks: props.footerLinks,
    footerText: props.footerText,
  });

  return (
    <UiPublicLayout {...props} footerLinks={footer.footerLinks} footerText={footer.footerText} />
  );
}
