import { Page } from '@ksojecki/purpose-ui/layout';
import { Menu, MenuNavLink } from '@ksojecki/purpose-ui/navigation';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ContentPageSummary } from '../shared';
import { loadPages } from './pagesApi';

export const ContentManagementPage = () => {
  const { t } = useTranslation('content');
  const [pages, setPages] = useState<ContentPageSummary[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const response = await loadPages();
        setPages(response.pages);
        setErrorMessage(null);
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : t('loadErrorDefault'));
      }
    })();
  }, [t]);

  return (
    <Page>
      <Page.Title>{t('managementTitle')}</Page.Title>
      <Page.Content>
        <div className="space-y-4">
          <p>{t('managementDescription')}</p>
          {errorMessage !== null ? (
            <p className="text-error">{errorMessage}</p>
          ) : (
            <Menu className="rounded-box bg-base-200">
              {pages.map((page) => (
                <MenuNavLink end key={page.slug} to={page.slug === 'home' ? '/' : `/${page.slug}`}>
                  {page.slug}
                </MenuNavLink>
              ))}
            </Menu>
          )}
        </div>
      </Page.Content>
    </Page>
  );
};
