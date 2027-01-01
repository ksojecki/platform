import { Alert } from '@ksojecki/purpose-ui/feedback';
import { Page } from '@ksojecki/purpose-ui/layout';
import { Prose } from '@ksojecki/purpose-ui/typography';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { ContentPage as ContentPageModel } from '../shared';
import { loadPageBySlug } from './pagesApi';
import { renderMarkdown } from './Markdown';

interface ContentPageProps {
  forcedSlug?: string;
}

export const ContentPage = ({ forcedSlug }: ContentPageProps) => {
  const { t } = useTranslation('content');
  const { slug: routeSlug } = useParams();
  const slug = forcedSlug ?? routeSlug ?? '';
  const [page, setPage] = useState<ContentPageModel | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const response = await loadPageBySlug(slug);

        setPage(response.page);
        setErrorMessage(null);
      } catch (error) {
        setPage(null);
        setErrorMessage(error instanceof Error ? error.message : t('loadErrorDefault'));
      }
    })();
  }, [slug, t]);

  const content = (
    <Page.Content>
      <Prose>
        {errorMessage !== null ? (
          <Alert purpose="error">{errorMessage}</Alert>
        ) : (
          renderMarkdown(page?.contentMd ?? '')
        )}
      </Prose>
    </Page.Content>
  );

  // Page requires a Page.Title child, so a page without a title skips the frame.
  if (!page?.title) {
    return <div className="flex flex-col gap-6">{content}</div>;
  }

  return (
    <Page>
      <Page.Title>{page.title}</Page.Title>
      {content}
    </Page>
  );
};
