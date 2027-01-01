import { useTranslation } from 'react-i18next';
import { useBuildLabel } from './useBuildLabel';

interface FooterLinkItem {
  label: string;
  to: string;
}

/** Appends the build label to the footer text and, when `whatsNewTo` is set, adds a link to it. */
export function useFooterBuildProps({
  footerLinks,
  footerText,
  whatsNewTo,
}: {
  footerLinks?: FooterLinkItem[];
  footerText?: string;
  whatsNewTo?: string;
}): { footerLinks: FooterLinkItem[] | undefined; footerText: string | undefined } {
  const { t } = useTranslation('common');
  const buildLabel = useBuildLabel();
  const text =
    buildLabel === null
      ? footerText
      : [footerText, buildLabel].filter((part) => part !== undefined && part !== '').join(' · ');
  const links =
    whatsNewTo === undefined || buildLabel === null
      ? footerLinks
      : [...(footerLinks ?? []), { label: t('whatsNew.link'), to: whatsNewTo }];

  return { footerLinks: links, footerText: text };
}
