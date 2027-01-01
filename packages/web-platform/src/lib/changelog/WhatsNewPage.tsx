import { useTranslation } from 'react-i18next';
import { Badge, EmptyState } from '@ksojecki/purpose-ui/feedback';
import { Divider } from '@ksojecki/purpose-ui/layout';
import { Heading } from '@ksojecki/purpose-ui/typography';
import { useLatestData } from '../hooks/useLatestData';
import { ErrorState } from '../shell/ErrorState';
import { LoadingState } from '../shell/LoadingState';
import { PageFrame } from '../shell/PageFrame';
import { getBuildInfo, getChangelog } from './buildInfoApi';
import { ChangelogBody } from './ChangelogBody';

async function loadWhatsNew() {
  const [entries, build] = await Promise.all([getChangelog(), getBuildInfo().catch(() => null)]);

  return { entries, currentVersion: build?.version ?? null };
}

/** Lists released versions, newest first, and marks the running one. */
export function WhatsNewPage() {
  const { t } = useTranslation('common');
  const { data, error, reload } = useLatestData(loadWhatsNew, []);
  let content;

  if (data === null) {
    content = error ? <ErrorState onRetry={reload} /> : <LoadingState />;
  } else if (data.entries.length === 0) {
    content = <EmptyState title={t('whatsNew.empty')} />;
  } else {
    content = (
      <div className="flex flex-col gap-6">
        {data.entries.map((entry) => (
          <section className="flex flex-col gap-3" key={entry.version}>
            <div className="flex items-center gap-2">
              <Heading level={2} size={3}>
                {`v${entry.version}`}
              </Heading>
              {entry.version === data.currentVersion ? (
                <Badge purpose="highlight">{t('whatsNew.current')}</Badge>
              ) : null}
            </div>
            <ChangelogBody body={entry.body} />
            <Divider />
          </section>
        ))}
      </div>
    );
  }

  return <PageFrame title={t('whatsNew.title')}>{content}</PageFrame>;
}
