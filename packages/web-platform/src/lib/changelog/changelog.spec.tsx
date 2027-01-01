import { render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { platformResources } from '../i18n/platformResources';
import { ChangelogBody } from './ChangelogBody';
import { useFooterBuildProps } from './footerBuildProps';
import { WhatsNewPage } from './WhatsNewPage';

function mockApi(routes: Record<string, unknown | null>) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const body = routes[url];

      return Promise.resolve(
        body === null || body === undefined
          ? new Response('nope', { status: 500 })
          : new Response(JSON.stringify(body), {
              headers: { 'content-type': 'application/json' },
              status: 200,
            }),
      );
    }),
  );
}

function wrap(children: React.ReactNode) {
  const i18n = createInstance();
  void i18n.use(initReactI18next).init({ lng: 'en', resources: platformResources });

  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>{children}</MemoryRouter>
    </I18nextProvider>,
  );
}

function FooterProbe() {
  const { footerLinks, footerText } = useFooterBuildProps({
    footerText: 'Demo',
    whatsNewTo: '/whats-new',
  });

  return (
    <p data-testid="probe">
      {footerText}|{footerLinks?.map((link) => `${link.label}=${link.to}`).join(',')}
    </p>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('footer build label', () => {
  it('shows version and short sha with a link', async () => {
    mockApi({
      '/api/version': { app: 'a', version: '1.2.3', sha: 'abcdef0123456', builtAt: null },
    });
    wrap(<FooterProbe />);

    await waitFor(() =>
      expect(screen.getByTestId('probe').textContent).toBe(
        "Demo · v1.2.3 (abcdef0)|What's new=/whats-new",
      ),
    );
  });

  it('shows the version alone when sha is null', async () => {
    mockApi({ '/api/version': { app: 'a', version: '1.2.3', sha: null, builtAt: null } });
    wrap(<FooterProbe />);

    await waitFor(() =>
      expect(screen.getByTestId('probe').textContent).toContain('Demo · v1.2.3|'),
    );
  });

  it('shows nothing extra when the request fails', async () => {
    mockApi({ '/api/version': null });
    wrap(<FooterProbe />);

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId('probe').textContent).toBe('Demo|');
  });
});

describe('WhatsNewPage', () => {
  it('lists entries and marks the current version', async () => {
    mockApi({
      '/api/version': { app: 'a', version: '1.1.0', sha: null, builtAt: null },
      '/api/changelog': [
        { version: '1.1.0', body: '### Minor Changes\n\n- Added tags' },
        { version: '1.0.0', body: '### Patch Changes\n\n- Fixed login' },
      ],
    });
    wrap(<WhatsNewPage />);

    expect(await screen.findByText('v1.1.0')).toBeTruthy();
    expect(screen.getByText('v1.0.0')).toBeTruthy();
    expect(screen.getByText('Added tags')).toBeTruthy();
    expect(screen.getAllByText('Current')).toHaveLength(1);
  });

  it('shows an empty state without entries', async () => {
    mockApi({
      '/api/version': { app: 'a', version: '1.0.0', sha: null, builtAt: null },
      '/api/changelog': [],
    });
    wrap(<WhatsNewPage />);

    expect(await screen.findByText('No releases yet.')).toBeTruthy();
  });
});

describe('ChangelogBody', () => {
  it('renders headings, bullets and paragraphs', () => {
    render(<ChangelogBody body={'### Minor Changes\n\n- One\n  - Nested\n\nPlain text'} />);

    expect(screen.getByRole('heading', { name: 'Minor Changes' })).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Plain text')).toBeTruthy();
  });
});
