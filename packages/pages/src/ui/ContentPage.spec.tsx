// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlatformPurposeUIProvider } from '@ksojecki/platform-web-platform';
import { ContentPage } from './ContentPage';
import { pagesI18nResources } from './i18n';
import { loadPageBySlug } from './pagesApi';

vi.mock('./pagesApi', () => ({
  loadPages: vi.fn<() => Promise<unknown>>(),
  loadPageBySlug: vi.fn<() => Promise<unknown>>(),
}));

const loadPageBySlugMock = vi.mocked(loadPageBySlug);

function renderContentPage() {
  const i18n = createInstance();
  void i18n.use(initReactI18next).init({
    lng: 'en',
    defaultNS: 'content',
    resources: { en: pagesI18nResources.en },
  });

  return render(
    <PlatformPurposeUIProvider>
      <MemoryRouter initialEntries={['/about']}>
        <I18nextProvider i18n={i18n}>
          <Routes>
            <Route path="/:slug" element={<ContentPage forcedSlug="home" />} />
          </Routes>
        </I18nextProvider>
      </MemoryRouter>
    </PlatformPurposeUIProvider>,
  );
}

describe('ContentPage', () => {
  beforeEach(() => {
    loadPageBySlugMock.mockReset();
  });

  it('loads the forced slug and renders the page markdown', async () => {
    loadPageBySlugMock.mockResolvedValue({
      page: { slug: 'home', contentMd: '## Stored heading\n\nStored body text.' },
    });

    renderContentPage();

    expect(await screen.findByText('Stored body text.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Stored heading' })).toBeTruthy();
    expect(loadPageBySlugMock).toHaveBeenCalledWith('home');
  });

  it('shows the error message when loading rejects', async () => {
    loadPageBySlugMock.mockRejectedValue(new Error('Page store unavailable'));

    renderContentPage();

    expect(await screen.findByText('Page store unavailable')).toBeTruthy();
  });

  it('shows the page title when the page has one', async () => {
    loadPageBySlugMock.mockResolvedValue({
      page: { slug: 'home', title: 'Sample App', contentMd: 'Body text.' },
    });

    renderContentPage();

    expect(await screen.findByRole('heading', { name: 'Sample App' })).toBeTruthy();
  });

  it('renders no title and never the slug when the page has no title', async () => {
    loadPageBySlugMock.mockResolvedValue({
      page: { slug: 'home', contentMd: 'Body text.' },
    });

    renderContentPage();

    expect(await screen.findByText('Body text.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'home' })).toBeNull();
    expect(screen.queryByText('home')).toBeNull();
  });

  it('renders a load error in an alert without a raw text-error element', async () => {
    loadPageBySlugMock.mockRejectedValue(new Error('Page store unavailable'));

    const { container } = renderContentPage();

    expect(await screen.findByText('Page store unavailable')).toBeTruthy();
    expect(container.querySelector('.text-error')).toBeNull();
  });
});
