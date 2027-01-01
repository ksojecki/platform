import { AVATAR_MAX_BYTES, type AuthUser } from '@ksojecki/platform-shared';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerPostgresTestDatabase } from '../plugins/database/postgres-test-helper.test-utils';
import sessionPlugin from '../plugins/session';
import { SESSION_COOKIE_NAME } from '../plugins/session/types';
import authRoutes from './auth';
import profileRoutes from './profile';

describe.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)('profile routes', () => {
  let server: FastifyInstance;
  let cookies: Record<string, string>;
  const initialUserId = 'initial-admin-user';
  const avatarPath = `/api/users/${initialUserId}/avatar`;

  beforeEach(async () => {
    server = Fastify();
    await registerPostgresTestDatabase(server);
    await server.register(sessionPlugin);
    server.decorate('authPolicy', { allowRegistration: true, allowOAuthAutoProvisioning: true });
    await server.register(authRoutes);
    await server.register(profileRoutes);
    const login = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'admin@example.test', password: 'admin1234' },
    });
    const sessionCookie = login.cookies.find(({ name }) => name === SESSION_COOKIE_NAME);
    if (login.statusCode !== 200 || sessionCookie === undefined) {
      throw new Error(`Could not sign in for profile tests: ${login.statusCode}`);
    }
    cookies = { [SESSION_COOKIE_NAME]: sessionCookie.value };
  });

  afterEach(async () => {
    await server.close();
  });

  async function readSessionAvatar() {
    const session = await server.inject({ url: '/api/auth/session', cookies });
    if (session.statusCode !== 200) {
      throw new Error(`Unexpected session response: ${session.statusCode}`);
    }
    return session.json<{ user: AuthUser }>().user;
  }

  function upload(payload: Buffer, contentType = 'image/jpeg') {
    return server.inject({
      method: 'PUT',
      url: '/api/profile/avatar',
      cookies,
      headers: { 'content-type': contentType },
      payload,
    });
  }

  function update(displayName: string) {
    return server.inject({
      method: 'PATCH',
      url: '/api/profile',
      cookies,
      payload: { name: ' Morgan ', surname: ' Rivers ', displayName },
    });
  }

  function remove() {
    return server.inject({ method: 'DELETE', url: '/api/profile/avatar', cookies });
  }

  it('trims names, leaves the email unchanged, and applies names to the current session', async () => {
    expect((await readSessionAvatar()).avatarUrl).toBeNull();
    const updated = await update(' Morgan R. ');
    expect(updated.statusCode).toBe(200);
    const names = {
      name: 'Morgan',
      surname: 'Rivers',
      displayName: 'Morgan R.',
      email: 'admin@example.test',
    };
    expect(updated.json()).toMatchObject(names);
    expect(updated.json()).not.toHaveProperty('passwordHash');
    expect(await readSessionAvatar()).toMatchObject(names);
    expect((await update('  ')).statusCode).toBe(400);
    expect((await update('x'.repeat(61))).statusCode).toBe(400);
    expect(await readSessionAvatar()).toMatchObject(names);
  });

  it('stores a clean WebP with a versioned URL; invalid uploads keep the previous version', async () => {
    const jpeg = await sharp({
      create: { width: 3000, height: 2000, channels: 3, background: '#326fff' },
    })
      .jpeg()
      .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '50/1 0/1 0/1' } })
      .toBuffer();
    expect((await sharp(jpeg).metadata()).exif).toBeDefined();

    const response = await upload(jpeg);
    expect(response.statusCode).toBe(200);
    const { avatarUrl } = response.json<AuthUser>();
    expect(avatarUrl).toMatch(/^\/api\/users\/initial-admin-user\/avatar\?v=\d+$/);
    expect((await readSessionAvatar()).avatarUrl).toBe(avatarUrl);

    const secondUser = await server.authStore.createUser('reader@example.test', 'Reader', '', null);
    const reader = await server.authStore.createSession(secondUser.id);
    const read = await server.inject({
      url: avatarUrl!,
      cookies: { [SESSION_COOKIE_NAME]: reader },
    });
    expect(read.statusCode).toBe(200);
    expect(read.headers).toMatchObject({
      'content-type': 'image/webp',
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-cache',
    });
    const preview = await sharp(read.rawPayload).metadata();
    expect(preview).toMatchObject({ format: 'webp', width: 256, height: 256 });
    expect(preview.exif).toBeUndefined();

    expect((await upload(Buffer.from('%PDF-1.7'), 'image/png')).statusCode).toBe(415);
    expect((await upload(Buffer.alloc(AVATAR_MAX_BYTES + 1))).statusCode).toBe(413);
    expect((await readSessionAvatar()).avatarUrl).toBe(avatarUrl);
    expect((await upload(jpeg)).json<AuthUser>().avatarUrl).not.toBe(avatarUrl);

    expect((await remove()).json<AuthUser>().avatarUrl).toBeNull();
    expect((await remove()).statusCode).toBe(200);
    expect((await server.inject({ url: avatarPath, cookies })).statusCode).toBe(404);
  });

  it('revalidates a cached avatar only while the session is valid', async () => {
    const jpeg = await sharp({
      create: { width: 64, height: 64, channels: 3, background: '#326fff' },
    })
      .jpeg()
      .toBuffer();
    const { avatarUrl } = (await upload(jpeg)).json<AuthUser>();
    const firstRead = await server.inject({ url: avatarUrl!, cookies });
    const tag = firstRead.headers.etag;
    expect(typeof tag).toBe('string');

    const cachedRead = () =>
      server.inject({ url: avatarUrl!, cookies, headers: { 'if-none-match': tag } });
    expect((await cachedRead()).statusCode).toBe(304);

    expect(
      (await server.inject({ method: 'POST', url: '/api/auth/logout', cookies })).statusCode,
    ).toBe(204);
    expect((await cachedRead()).statusCode).toBe(401);
  });

  it('requires a session for every profile route', async () => {
    expect((await server.inject({ method: 'PATCH', url: '/api/profile' })).statusCode).toBe(401);
    expect((await server.inject({ method: 'PUT', url: '/api/profile/avatar' })).statusCode).toBe(
      401,
    );
    expect((await server.inject({ method: 'DELETE', url: '/api/profile/avatar' })).statusCode).toBe(
      401,
    );
    expect((await server.inject({ url: avatarPath })).statusCode).toBe(401);
  });
});
