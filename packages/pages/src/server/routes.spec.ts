import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { ContentPage, ContentPageSummary } from '../shared';
import type { PageStore } from './store';
import { registerPagesRoutes } from './routes';

const page: ContentPage = { slug: 'about', contentMd: '# About' };
const pageSummaries: ContentPageSummary[] = [{ slug: page.slug }];

function createRouteServer(authenticated = false) {
  const server = Fastify();
  const pageStore: PageStore = {
    listPages: vi.fn<() => Promise<ContentPageSummary[]>>(async () => pageSummaries),
    findPageBySlug: vi.fn<(slug: string) => Promise<ContentPage | undefined>>(async (slug) =>
      slug === page.slug ? page : undefined,
    ),
  };

  server.decorateRequest('authenticatedSession', undefined as never);
  server.decorate('requireAuthenticatedSession', async (request, reply) => {
    if (request.authenticatedSession === undefined) {
      await reply.status(401).send({ message: 'Not authenticated.' });
    }
  });
  if (authenticated) {
    server.addHook('onRequest', async (request) => {
      request.authenticatedSession = {
        token: 'test-session',
        userId: 'user-1',
        expiresAt: Date.now() + 60_000,
        userEmail: 'user@example.com',
        userName: 'Test',
        userSurname: 'User',
        userDisplayName: 'Test User',
        userAvatarUrl: null,
        userRole: 'user',
      };
    });
  }

  registerPagesRoutes(server, pageStore);
  return { server, pageStore };
}

describe('pages routes with a mocked store', () => {
  it('returns a public page by slug through the store boundary', async () => {
    const { server, pageStore } = createRouteServer();
    try {
      const response = await server.inject('/api/pages/about');
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ page });
      expect(pageStore.findPageBySlug).toHaveBeenCalledWith('about');
    } finally {
      await server.close();
    }
  });

  it('returns 404 when the public slug is missing', async () => {
    const { server, pageStore } = createRouteServer();
    try {
      const response = await server.inject('/api/pages/missing');
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ message: 'Page not found.' });
      expect(pageStore.findPageBySlug).toHaveBeenCalledWith('missing');
    } finally {
      await server.close();
    }
  });

  it('lists pages for an authenticated user through the store boundary', async () => {
    const { server, pageStore } = createRouteServer(true);
    try {
      const response = await server.inject('/api/pages');
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ pages: pageSummaries });
      expect(pageStore.listPages).toHaveBeenCalledOnce();
    } finally {
      await server.close();
    }
  });

  it('rejects unauthenticated list requests before querying the store', async () => {
    const { server, pageStore } = createRouteServer();
    try {
      const response = await server.inject('/api/pages');
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({ message: 'Not authenticated.' });
      expect(pageStore.listPages).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });
});
