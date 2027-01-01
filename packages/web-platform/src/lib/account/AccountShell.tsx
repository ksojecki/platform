import type { AuthUser } from '@ksojecki/platform-shared/contracts';
import { Avatar } from '@ksojecki/purpose-ui/data';
import { Divider, PageContainer, PageHeader, Section } from '@ksojecki/purpose-ui/layout';
import type { AccountSection } from './types';

export interface AccountShellProps {
  roleLabel: string;
  sections: AccountSection[];
  title: string;
  user: AuthUser | null;
  welcomeMessage: string;
}

export function AccountShell({
  roleLabel,
  sections,
  title,
  user,
  welcomeMessage,
}: AccountShellProps) {
  return (
    <div className="w-full p-4">
      <PageContainer className="flex flex-col gap-4">
        <PageHeader
          appearance="plain"
          description={user === null ? welcomeMessage : undefined}
          meta={
            user === null ? undefined : (
              <div className="flex min-w-0 items-center gap-4">
                <Avatar
                  decorative
                  name={user.displayName}
                  size="xl"
                  src={user.avatarUrl ?? undefined}
                />
                <div className="min-w-0 wrap-anywhere">
                  <div className="text-lg font-semibold text-base-content">{user.displayName}</div>
                  <div>{user.email}</div>
                  <div>
                    {roleLabel}: {user.role}
                  </div>
                </div>
              </div>
            )
          }
          title={title}
        />
        {sections.map((section) => (
          <div key={section.id}>
            <Divider className="my-4" />
            {section.title === undefined ? (
              <section>{section.content}</section>
            ) : (
              <Section
                appearance="plain"
                className="md:grid md:grid-cols-[14rem_minmax(0,1fr)] md:gap-8"
                contentClassName="min-w-0 md:mt-0"
                description={section.description}
                title={section.title}
              >
                {section.content}
              </Section>
            )}
          </div>
        ))}
      </PageContainer>
    </div>
  );
}
