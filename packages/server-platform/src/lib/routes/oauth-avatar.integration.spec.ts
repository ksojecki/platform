import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import type * as NodeHttps from 'node:https';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE_NAME } from '../plugins/session/types';
import { createServer, startOAuthFlow } from './oauth.spec.helpers';

type MockGet = (
  url: URL,
  options: Pick<NodeHttps.RequestOptions, 'signal'>,
  resolve: (response: Readable & Pick<IncomingMessage, 'statusCode' | 'headers'>) => void,
) => EventEmitter;

const { httpsGet } = vi.hoisted(() => ({ httpsGet: vi.fn<MockGet>() }));
vi.mock('node:https', async (importOriginal) => ({
  ...(await importOriginal<typeof NodeHttps>()),
  get: httpsGet,
}));

describe.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)('OAuth profile picture', () => {
  let server: Awaited<ReturnType<typeof createServer>>;
  let photo: Buffer;
  let status: number;
  let location: string | undefined;
  let warn: ReturnType<typeof vi.spyOn>;
  const avatarUrl = 'https://provider.example/photo.png';

  beforeEach(async () => {
    server = await createServer();
    warn = vi.spyOn(server.log, 'warn');
    photo = await sharp({
      create: { width: 300, height: 240, channels: 3, background: '#926d32' },
    })
      .png()
      .toBuffer();
    status = 200;
    location = undefined;
    httpsGet.mockImplementation((_url, options, resolve) => {
      const request = new EventEmitter();
      queueMicrotask(() => {
        if (options.signal?.aborted) {
          request.emit('error', options.signal.reason);
        } else {
          resolve(
            Object.assign(Readable.from([photo]), { statusCode: status, headers: { location } }),
          );
        }
      });
      return request;
    });
  });

  afterEach(async () => {
    await server.close();
    httpsGet.mockReset();
    vi.restoreAllMocks();
  });

  async function signInWithPicture(picture = avatarUrl) {
    const getUserInfo = server.oauth.getUserInfo.bind(server.oauth);
    const service = vi.spyOn(server.oauth, 'getUserInfo').mockImplementation(async (...args) => ({
      ...(await getUserInfo(...args)),
      picture,
    }));
    try {
      const flow = await startOAuthFlow(server, '/api/auth/oauth/authorize/google');
      const callback = await server.inject({
        method: 'POST',
        url: '/api/auth/oauth/callback/google',
        payload: { code: 'synthetic', state: flow.state },
        cookies: flow.cookies,
      });
      expect(callback.statusCode).toBe(200);
      expect(callback.cookies.find(({ name }) => name === SESSION_COOKIE_NAME)?.value).toBeTruthy();
      const user = await server.authStore.findUserByOAuthProvider('google', 'google-user-1');
      expect(user).toBeDefined();
      return user!;
    } finally {
      service.mockRestore();
    }
  }

  it('imports a new user’s picture and keeps the stored avatar on later sign-ins', async () => {
    const user = await signInWithPicture();
    const avatar = await vi.waitFor(async () => {
      const storedAvatar = await server.profileStore.getAvatar(user.id);
      expect(storedAvatar).toBeInstanceOf(Buffer);
      return storedAvatar;
    });
    expect(await sharp(avatar!).metadata()).toMatchObject({
      format: 'webp',
      width: 256,
      height: 256,
    });
    const returningUser = await signInWithPicture();
    expect(returningUser.avatarUrl).toMatch(/^\/api\/users\/.+\/avatar\?v=\d+$/);
    expect(httpsGet).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('preserves a manual avatar choice (removed: %s)', async (removed) => {
    const user = await server.authStore.createUser(
      'oauth-google@example.test',
      'Morgan',
      'Rivers',
      null,
    );
    await server.profileStore.setAvatar(
      user.id,
      removed ? null : await sharp(photo).webp().toBuffer(),
    );
    expect((await signInWithPicture()).avatarUrl === null).toBe(removed);
    expect(httpsGet).not.toHaveBeenCalled();
  });

  it('still signs in when the download times out', async () => {
    let finishDownload!: () => void;
    httpsGet.mockImplementationOnce((_url, _options, _resolve) => {
      const request = new EventEmitter();
      finishDownload = () => request.emit('error', new Error('Timed out'));
      return request;
    });
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementationOnce((milliseconds) => {
      expect(milliseconds).toBe(5_000);
      return timeout(milliseconds);
    });
    expect((await signInWithPicture()).avatarUrl).toBeNull();
    await vi.waitFor(() => expect(httpsGet).toHaveBeenCalledOnce());
    finishDownload();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
    expect(httpsGet).toHaveBeenCalledTimes(1);
  });

  it.each(['http://provider.example/photo.png', 'https://127.0.0.1/photo.png'])(
    'does not fetch an unsuitable picture URL',
    async (picture) => {
      expect((await signInWithPicture(picture)).avatarUrl).toBeNull();
      await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
      expect(httpsGet).not.toHaveBeenCalled();
    },
  );

  it('does not block sign-in on an HTTP error', async () => {
    status = 404;
    expect((await signInWithPicture()).avatarUrl).toBeNull();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
    expect(httpsGet).toHaveBeenCalledTimes(1);
  });

  it('limits redirect hops and checks the destination on every hop', async () => {
    status = 302;
    location = '/more';
    expect((await signInWithPicture()).avatarUrl).toBeNull();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
    expect(httpsGet).toHaveBeenCalledTimes(4);
    httpsGet.mockClear();
    location = 'https://127.0.0.1/photo.png';
    expect((await signInWithPicture()).avatarUrl).toBeNull();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
    expect(httpsGet).toHaveBeenCalledTimes(1);
  });
});
