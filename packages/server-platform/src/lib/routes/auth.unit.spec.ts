import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import authRoutes from './auth';

describe('auth routes with mocked stores', () => {
  it('creates a session after valid credentials and reads the preferred language', async () => {
    const user = {
      id: 'user-1',
      email: 'owner@example.com',
      name: 'Casey',
      surname: 'Example',
      displayName: 'Casey Example',
      role: 'admin' as const,
      passwordHash: 'hashed',
    };
    const findUserByEmail = vi.fn<() => Promise<typeof user>>(async () => user);
    const verifyPassword = vi.fn<() => Promise<boolean>>(async () => true);
    const startSession = vi.fn<() => Promise<void>>(async () => undefined);
    const getUserPreferredLanguage = vi.fn<() => Promise<string>>(async () => 'pl');
    const server = Fastify();
    server.decorate('authStore', { findUserByEmail, verifyPassword } as never);
    server.decorate('userSettingsStore', { getUserPreferredLanguage } as never);
    server.decorateReply('startSession', startSession);

    authRoutes(server);
    try {
      const response = await server.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: user.email, password: 'correct' },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        authenticated: true,
        user: { id: user.id, email: user.email, preferredLanguage: 'pl' },
      });
      expect(findUserByEmail).toHaveBeenCalledWith(user.email);
      expect(verifyPassword).toHaveBeenCalledWith('correct', user.passwordHash);
      expect(startSession).toHaveBeenCalledWith(user.id);
    } finally {
      await server.close();
    }
  });

  it('rejects invalid credentials without starting a session', async () => {
    const findUserByEmail = vi.fn<() => Promise<undefined>>(async () => undefined);
    const verifyPassword = vi.fn<() => Promise<boolean>>(async () => false);
    const startSession = vi.fn<() => Promise<void>>(async () => undefined);
    const server = Fastify();
    server.decorate('authStore', { findUserByEmail, verifyPassword } as never);
    server.decorate('userSettingsStore', {
      getUserPreferredLanguage: vi.fn<() => Promise<string>>(),
    } as never);
    server.decorateReply('startSession', startSession);

    authRoutes(server);
    try {
      const response = await server.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'unknown@example.com', password: 'wrong' },
      });

      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        message: 'Invalid email or password.',
      });
      // The unknown-email branch still runs one password check against a dummy hash.
      expect(verifyPassword).toHaveBeenCalledOnce();
      expect(startSession).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });

  it('returns the same status and body for unknown email and wrong password', async () => {
    const user = {
      id: 'user-1',
      email: 'owner@example.com',
      name: 'Casey',
      surname: 'Example',
      displayName: 'Casey Example',
      role: 'admin' as const,
      passwordHash: 'hashed',
    };
    const findUserByEmail = vi.fn<(email: string) => Promise<typeof user | undefined>>(
      async (email) => (email === user.email ? user : undefined),
    );
    const server = Fastify();
    server.decorate('authStore', {
      findUserByEmail,
      verifyPassword: async () => false,
    } as never);
    authRoutes(server);
    try {
      const unknown = await server.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'unknown@example.com', password: 'wrong' },
      });
      const wrongPassword = await server.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: user.email, password: 'wrong' },
      });

      expect(unknown.statusCode).toBe(401);
      expect(wrongPassword.statusCode).toBe(unknown.statusCode);
      expect(wrongPassword.json()).toEqual(unknown.json());
    } finally {
      await server.close();
    }
  });

  it('returns 429 on the 11th login attempt from the same client within the window', async () => {
    const server = Fastify();
    server.decorate('authStore', {
      findUserByEmail: async () => undefined,
      verifyPassword: async () => false,
    } as never);
    authRoutes(server);
    try {
      const payload = { email: 'unknown@example.com', password: 'wrong' };
      const attempts = Array.from({ length: 10 }, () =>
        server.inject({ method: 'POST', url: '/api/auth/login', payload }),
      );
      const responses = await Promise.all(attempts);
      expect(responses.map((response) => response.statusCode)).toEqual(Array(10).fill(401));

      const limited = await server.inject({ method: 'POST', url: '/api/auth/login', payload });

      expect(limited.statusCode).toBe(429);
      expect(limited.json()).toMatchObject({ message: 'Too many attempts. Try again later.' });
    } finally {
      await server.close();
    }
  });

  it('rejects registration with a password shorter than the minimum length', async () => {
    const createUser = vi.fn<() => Promise<never>>();
    const server = Fastify();
    server.decorate('authPolicy', {
      allowRegistration: true,
      allowOAuthAutoProvisioning: false,
    } as never);
    server.decorate('authStore', { createUser } as never);
    authRoutes(server);
    try {
      const response = await server.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'new@example.com', name: 'New', surname: 'User', password: 'short7x' },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ message: 'New password must be at least 8 characters.' });
      expect(createUser).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });
});
