import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { SessionResponse } from '@ksojecki/platform-shared';
import { registerPostgresTestDatabase } from '../plugins/database/postgres-test-helper.test-utils';
import sessionPlugin from '../plugins/session';
import { SESSION_COOKIE_NAME } from '../plugins/session/types';
import authRoutes from './auth';

describe.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)('auth routes', () => {
  it('creates a session on successful login and returns it', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);
    server.decorate('authPolicy', {
      allowRegistration: true,
      allowOAuthAutoProvisioning: true,
    });

    authRoutes(server);

    const loginResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: 'admin@example.test',
        password: 'admin1234',
      },
    });

    expect(loginResponse.statusCode).toBe(200);

    const sessionCookie = loginResponse.cookies.find(
      (cookie) => cookie.name === SESSION_COOKIE_NAME,
    );

    expect(sessionCookie).toBeDefined();

    await server.userSettingsStore.updateUserPreferredLanguage('initial-admin-user', 'pl');

    const sessionResponse = await server.inject({
      method: 'GET',
      url: '/api/auth/session',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionCookie?.value ?? '',
      },
    });

    expect(sessionResponse.statusCode).toBe(200);
    expect(sessionResponse.json()).toEqual({
      authenticated: true,
      user: {
        id: 'initial-admin-user',
        email: 'admin@example.test',
        name: 'Administrator',
        surname: '',
        displayName: 'Administrator',
        avatarUrl: null,
        role: 'admin',
        preferredLanguage: 'pl',
      },
    });

    await server.close();
  });

  it('returns unauthorized when requesting the session without a cookie', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);
    server.decorate('authPolicy', {
      allowRegistration: true,
      allowOAuthAutoProvisioning: true,
    });

    authRoutes(server);

    const response = await server.inject({
      method: 'GET',
      url: '/api/auth/session',
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ message: 'Not authenticated.' });

    await server.close();
  });

  it('returns unauthorized for wrong credentials', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);
    server.decorate('authPolicy', {
      allowRegistration: true,
      allowOAuthAutoProvisioning: true,
    });

    authRoutes(server);

    const response = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: 'admin@example.test',
        password: 'wrong-password',
      },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ message: 'Invalid email or password.' });

    await server.close();
  });

  it('persists a changed password and accepts only the new password on login', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);
    server.decorate('authPolicy', {
      allowRegistration: true,
      allowOAuthAutoProvisioning: true,
    });
    authRoutes(server);

    const login = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'admin@example.test', password: 'admin1234' },
    });
    const sessionCookie = login.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME);
    expect(sessionCookie).toBeDefined();

    const changed = await server.inject({
      method: 'POST',
      url: '/api/auth/password',
      cookies: { [SESSION_COOKIE_NAME]: sessionCookie?.value ?? '' },
      payload: { currentPassword: 'admin1234', newPassword: 'changed1234' },
    });
    expect(changed.statusCode).toBe(204);

    const oldPasswordLogin = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'admin@example.test', password: 'admin1234' },
    });
    expect(oldPasswordLogin.statusCode).toBe(401);

    const newPasswordLogin = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'admin@example.test', password: 'changed1234' },
    });
    expect(newPasswordLogin.statusCode).toBe(200);
    await server.close();
  });

  it('registers a new user and creates a session', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);
    server.decorate('authPolicy', {
      allowRegistration: true,
      allowOAuthAutoProvisioning: true,
    });

    authRoutes(server);

    const response = await server.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'newuser@example.com',
        name: 'John',
        surname: 'Doe',
        password: 'secret123',
      },
    });

    expect(response.statusCode).toBe(201);

    const body = response.json<SessionResponse>();
    expect(body.authenticated).toBe(true);
    expect(body.user.email).toBe('newuser@example.com');
    expect(body.user.name).toBe('John');
    expect(body.user.surname).toBe('Doe');
    expect(body.user.displayName).toBe('John Doe');
    expect(body.user.role).toBe('user');
    expect(body.user.preferredLanguage).toBe('en');

    const sessionCookie = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME);
    expect(sessionCookie).toBeDefined();

    await server.close();
  });

  it('returns 400 when password is missing during registration', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);
    server.decorate('authPolicy', {
      allowRegistration: true,
      allowOAuthAutoProvisioning: true,
    });

    authRoutes(server);

    const response = await server.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'oauthuser@example.com',
        name: 'Jane',
        surname: 'Smith',
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      message: 'Email, name, surname, and password are required.',
    });

    await server.close();
  });

  it('returns 409 when registering with an existing email', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);
    server.decorate('authPolicy', {
      allowRegistration: true,
      allowOAuthAutoProvisioning: true,
    });

    authRoutes(server);

    const response = await server.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'admin@example.test',
        name: 'Another',
        surname: 'Admin',
        password: 'password123',
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      message: 'A user with this email already exists.',
    });

    await server.close();
  });

  it('returns 400 when required fields are missing in registration', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);
    server.decorate('authPolicy', {
      allowRegistration: true,
      allowOAuthAutoProvisioning: true,
    });

    authRoutes(server);

    const response = await server.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'newuser@example.com',
      },
    });

    expect(response.statusCode).toBe(400);

    await server.close();
  });

  it('blocks registration when the project auth policy disables it', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);
    server.decorate('authPolicy', {
      allowRegistration: false,
      allowOAuthAutoProvisioning: true,
    });

    await server.register(async (child) => {
      authRoutes(child);
    });

    const response = await server.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'newuser@example.com',
        name: 'New',
        surname: 'User',
        password: 'secret123',
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ message: 'Registration is disabled.' });
    await server.close();
  });
});
