import type { ReactNode } from 'react';
import { ButtonSizeProvider } from '@ksojecki/purpose-ui/actions';
import { PageHeader } from '@ksojecki/purpose-ui/layout';

export function PageFrame({
  title,
  actions,
  breadcrumbs,
  children,
}: {
  title: string;
  actions?: ReactNode;
  breadcrumbs?: ReactNode;
  children: ReactNode;
}) {
  const header = (
    <PageHeader
      actions={
        actions === undefined ? undefined : (
          <ButtonSizeProvider size="sm">
            <div>{actions}</div>
          </ButtonSizeProvider>
        )
      }
      appearance="plain"
      title={title}
    />
  );
  return (
    <div className="flex w-full flex-col gap-6">
      {breadcrumbs === undefined ? (
        header
      ) : (
        <div className="flex flex-col gap-2">
          {breadcrumbs}
          {header}
        </div>
      )}
      {children}
    </div>
  );
}
