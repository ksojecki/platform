import Fastify from 'fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import authRoutes from './auth';

function createPasswordRouteServer(
  options: { authenticated?: boolean; validPassword?: boolean } = {},
) {
  const user = {
    id: 'user-1',
    email: 'owner@example.com',
    name: 'Casey',
    surname: 'Example',
    displayName: 'Casey Example',
    role: 'admin' as const,
    passwordHash: 'old-hash',
  };
  const findUserById = vi.fn<() => Promise<typeof user>>(async () => user);
  const verifyPassword = vi.fn<(password: string, passwordHash: string) => Promise<boolean>>(
    async () => options.validPassword ?? true,
  );
  const updatePasswordHash = vi.fn<
    (userId: string, expectedPasswordHash: string, newPasswordHash: string) => Promise<boolean>
  >(async () => true);
  const deleteOtherSessions = vi.fn<(userId: string, keepToken: string) => Promise<void>>(
    async () => undefined,
  );
  const server = Fastify();
  server.decorate('authStore', {
    findUserById,
    verifyPassword,
    updatePasswordHash,
    deleteOtherSessions,
  } as never);
  server.decorate('requireAuthenticatedSession', (async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    if (options.authenticated === false) {
      await reply.status(401).send({ message: 'Not authenticated.' });
      return;
    }
    (
      request as typeof request & { authenticatedSession: { userId: string } }
    ).authenticatedSession = {
      userId: user.id,
      token: 'current-token',
    } as never;
  }) as never);
  authRoutes(server);
  return { server, findUserById, verifyPassword, updatePasswordHash, deleteOtherSessions, user };
}

describe('auth password change route with mocked stores', () => {
  it('requires an authenticated session before changing a password', async () => {
    const { server, findUserById } = createPasswordRouteServer({
      authenticated: false,
    });
    try {
      const response = await server.inject({
        method: 'POST',
        url: '/api/auth/password',
        payload: { currentPassword: 'current123', newPassword: 'newpass123' },
      });
      expect(response.statusCode).toBe(401);
      expect(findUserById).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });

  it.each([
    [{ newPassword: 'newpass123' }, 'Current and new passwords are required.'],
    [{ currentPassword: '', newPassword: 'newpass123' }, 'Current and new passwords are required.'],
    [{ currentPassword: 'current123', newPassword: '' }, 'Current and new passwords are required.'],
    [
      { currentPassword: 'current123', newPassword: 'short' },
      'New password must be at least 8 characters.',
    ],
    [
      { currentPassword: 'current123', newPassword: 12345678 },
      'Current and new passwords are required.',
    ],
  ])('rejects invalid password change payload %j', async (payload, message) => {
    const { server, findUserById } = createPasswordRouteServer();
    try {
      const response = await server.inject({
        method: 'POST',
        url: '/api/auth/password',
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ message });
      expect(findUserById).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });

  it('rejects an incorrect current password', async () => {
    const { server, updatePasswordHash } = createPasswordRouteServer({
      validPassword: false,
    });
    try {
      const response = await server.inject({
        method: 'POST',
        url: '/api/auth/password',
        payload: {
          currentPassword: 'wrong-password',
          newPassword: 'newpass123',
        },
      });
      expect(response.statusCode).toBe(401);
      expect(updatePasswordHash).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });

  it('rejects an update when the password changed after verification', async () => {
    const { server, updatePasswordHash } = createPasswordRouteServer();
    updatePasswordHash.mockResolvedValue(false);
    try {
      const response = await server.inject({
        method: 'POST',
        url: '/api/auth/password',
        payload: { currentPassword: 'current123', newPassword: 'newpass123' },
      });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({ message: 'Current password is incorrect.' });
      expect(updatePasswordHash).toHaveBeenCalledOnce();
    } finally {
      await server.close();
    }
  });

  it('stores a new hash for the authenticated user and returns no content', async () => {
    const { server, updatePasswordHash, user } = createPasswordRouteServer();
    try {
      const response = await server.inject({
        method: 'POST',
        url: '/api/auth/password',
        payload: { currentPassword: 'current123', newPassword: 'newpass123' },
      });
      expect(response.statusCode).toBe(204);
      expect(updatePasswordHash).toHaveBeenCalledOnce();
      expect(updatePasswordHash.mock.calls[0]?.[0]).toBe(user.id);
      expect(updatePasswordHash.mock.calls[0]?.[1]).toBe(user.passwordHash);
      expect(updatePasswordHash.mock.calls[0]?.[2]).not.toBe('newpass123');
    } finally {
      await server.close();
    }
  });

  it.each([
    ['true', { signOutOtherSessions: true }, true],
    ['false', { signOutOtherSessions: false }, false],
    ['absent', {}, false],
  ])(
    'signs out other sessions only when the flag is true (%s)',
    async (_label, extra, shouldSignOut) => {
      const { server, deleteOtherSessions, user } = createPasswordRouteServer();
      try {
        const response = await server.inject({
          method: 'POST',
          url: '/api/auth/password',
          payload: { currentPassword: 'current123', newPassword: 'newpass123', ...extra },
        });
        expect(response.statusCode).toBe(204);
        expect(deleteOtherSessions.mock.calls).toEqual(
          shouldSignOut ? [[user.id, 'current-token']] : [],
        );
      } finally {
        await server.close();
      }
    },
  );

  it('keeps other sessions when the password change is rejected', async () => {
    const { server, deleteOtherSessions } = createPasswordRouteServer({ validPassword: false });
    try {
      const response = await server.inject({
        method: 'POST',
        url: '/api/auth/password',
        payload: {
          currentPassword: 'wrong-password',
          newPassword: 'newpass123',
          signOutOtherSessions: true,
        },
      });
      expect(response.statusCode).toBe(401);
      expect(deleteOtherSessions).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });
});
