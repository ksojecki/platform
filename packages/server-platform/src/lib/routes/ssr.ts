import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fastifyMiddie from '@fastify/middie';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ViteDevServer } from 'vite';

export interface ServerPlatformSsrProductionPaths {
  clientRoot: string;
  serverEntryPath: string;
}

export interface ServerPlatformSsrOptions {
  webRoot: string;
  production: ServerPlatformSsrProductionPaths;
}

type RenderFunction = (url: string) => Promise<string> | string;

interface RenderModule {
  render: RenderFunction;
}

const IMMUTABLE_ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const STATIC_REVALIDATE_CACHE_CONTROL = 'no-cache';
const SSR_HTML_CACHE_CONTROL = 'private, no-cache';

function isHashedAsset(clientRoot: string, filePath: string): boolean {
  const relative = path.relative(clientRoot, filePath);
  return relative === 'assets' || relative.startsWith(`assets${path.sep}`);
}

async function registerProductionSsr(
  fastify: FastifyInstance,
  production: ServerPlatformSsrProductionPaths,
): Promise<void> {
  const clientRoot = path.resolve(production.clientRoot);
  const serverEntryPath = path.resolve(production.serverEntryPath);
  const template = await readFile(path.join(clientRoot, 'index.html'), 'utf-8');

  await fastify.register(fastifyStatic, {
    root: clientRoot,
    prefix: '/',
    index: false,
    wildcard: false,
    cacheControl: false,
    allowedPath: (pathName) => pathName !== '/index.html',
    setHeaders(reply, filePath) {
      reply.header(
        'Cache-Control',
        isHashedAsset(clientRoot, filePath)
          ? IMMUTABLE_ASSET_CACHE_CONTROL
          : STATIC_REVALIDATE_CACHE_CONTROL,
      );
    },
  });

  const serverModule = await import(pathToFileURL(serverEntryPath).href);

  if (!isRenderModule(serverModule)) {
    throw new Error('SSR module does not export a render function.');
  }

  fastify.get('/*', async (request, reply) => {
    const url = request.raw.url ?? '/';

    if (isApiRequest(url)) {
      reply.callNotFound();
      return;
    }

    try {
      const html = await renderPage(url, template, serverModule.render);
      applySsrSecurityHeaders(url, reply);
      reply.header('Cache-Control', SSR_HTML_CACHE_CONTROL);
      await reply.type('text/html').send(html);
    } catch (error) {
      request.log.error(error);
      await reply.status(500).type('text/plain').send('SSR render failed');
    }
  });
}

async function renderDevPage(
  vite: ViteDevServer,
  templatePath: string,
  url: string,
): Promise<string> {
  const template = await readFile(templatePath, 'utf-8');
  const transformedTemplate = await vite.transformIndexHtml(url, template);
  const serverModule = await vite.ssrLoadModule('/src/entry-server.tsx');

  if (!isRenderModule(serverModule)) {
    throw new Error('SSR module does not export a render function.');
  }

  return renderPage(url, transformedTemplate, serverModule.render);
}

async function handleDevRenderError(
  vite: ViteDevServer,
  request: FastifyRequest,
  reply: FastifyReply,
  error: unknown,
): Promise<void> {
  if (error instanceof Error) {
    vite.ssrFixStacktrace(error);
  }

  request.log.error(error);
  await reply.status(500).type('text/plain').send('SSR render failed');
}

async function registerDevSsr(fastify: FastifyInstance, webRoot: string): Promise<void> {
  await fastify.register(fastifyMiddie);

  const { createServer } = await import('vite');
  const vite = await createServer({
    root: webRoot,
    appType: 'custom',
    server: {
      middlewareMode: true,
      hmr: {
        server: fastify.server,
      },
    },
  });

  fastify.use(vite.middlewares);

  const templatePath = path.join(webRoot, 'index.html');

  fastify.addHook('onClose', async () => {
    await vite.close();
  });

  fastify.get('/*', async (request, reply) => {
    const url = request.raw.url ?? '/';

    if (isApiRequest(url)) {
      reply.callNotFound();
      return;
    }

    try {
      const html = await renderDevPage(vite, templatePath, url);
      applySsrSecurityHeaders(url, reply);
      await reply.type('text/html').send(html);
    } catch (error) {
      await handleDevRenderError(vite, request, reply, error);
    }
  });
}

export default async function (fastify: FastifyInstance, options: ServerPlatformSsrOptions) {
  const webRoot = path.resolve(options.webRoot);

  if (process.env.NODE_ENV === 'production') {
    await registerProductionSsr(fastify, options.production);
    return;
  }

  await registerDevSsr(fastify, webRoot);
}

function isApiRequest(url: string): boolean {
  return url === '/api' || url.startsWith('/api/');
}

function applySsrSecurityHeaders(url: string, reply: FastifyReply): void {
  const pathname = url.split('?')[0] ?? '/';
  if (pathname === '/invite' || pathname.startsWith('/invite/')) {
    reply.header('Referrer-Policy', 'no-referrer');
  }
}

async function renderPage(url: string, template: string, render: RenderFunction): Promise<string> {
  const appHtml = await render(url);
  return template.replace('<!--ssr-outlet-->', appHtml);
}

function isRenderModule(value: unknown): value is RenderModule {
  return isRecord(value) && typeof value.render === 'function';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
