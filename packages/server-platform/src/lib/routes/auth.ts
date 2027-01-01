import { randomBytes } from 'node:crypto';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type {
  AuthenticationMethodsResponseBody,
  LoginRequestBody,
  OAuthProviderType,
  RegisterRequestBody,
  SessionResponse,
  UpdatePasswordRequestBody,
} from '@ksojecki/platform-shared';
import { MIN_PASSWORD_LENGTH } from '@ksojecki/platform-shared';
import { hashPasswordAsync } from '../plugins/database/password';
import { logAndSendError } from '../errorHandler';
import { toAuthUser } from './auth-user';

const OAUTH_PROVIDERS: OAuthProviderType[] = ['google', 'apple', 'facebook', 'pocketid'];

const PASSWORD_TOO_SHORT_MESSAGE = `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`;

export interface AuthRouteOptions {
  /** Attempts allowed per client IP for each rate-limited route within the window. */
  rateLimit?: { max: number; timeWindow: number };
}

const DEFAULT_RATE_LIMIT = { max: 10, timeWindow: 15 * 60 * 1000 };

// statusCode is required so the rate-limit plugin answers 429 instead of 500.
function rateLimitedResponse() {
  return { statusCode: 429, message: 'Too many attempts. Try again later.' };
}

let dummyPasswordHash: Promise<string> | undefined;

// Login verifies against this hash when the email is unknown so both branches cost one scrypt run.
function getDummyPasswordHash(): Promise<string> {
  dummyPasswordHash ??= hashPasswordAsync(randomBytes(16).toString('hex'));
  return dummyPasswordHash;
}

function createLoginHandler(fastify: FastifyInstance) {
  return async (
    request: FastifyRequest<{ Body: LoginRequestBody }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const { email, password } = request.body;
    const user = await fastify.authStore.findUserByEmail(email);
    const passwordMatches = await fastify.authStore.verifyPassword(
      password,
      user?.passwordHash ?? (await getDummyPasswordHash()),
    );

    if (user === undefined || !passwordMatches) {
      await reply.status(401).send({ message: 'Invalid email or password.' });
      return;
    }

    await reply.startSession(user.id);
    const sessionResponse: SessionResponse = {
      authenticated: true,
      user: await toAuthUser(fastify, user),
    };

    await reply.send(sessionResponse);
  };
}

async function sendRegistrationError(
  fastify: FastifyInstance,
  reply: FastifyReply,
  error: unknown,
): Promise<void> {
  if (error instanceof Error && error.message === 'A user with this email already exists.') {
    await reply.status(409).send({ message: error.message });
    return;
  }

  await logAndSendError(fastify, reply, error, 500, 'Registration failed.');
}

async function rejectInvalidRegistration(
  fastify: FastifyInstance,
  request: FastifyRequest<{ Body: RegisterRequestBody }>,
  reply: FastifyReply,
): Promise<boolean> {
  if (!fastify.authPolicy?.allowRegistration) {
    await reply.status(403).send({ message: 'Registration is disabled.' });
    return true;
  }

  const { email, name, surname, password } = request.body;

  if (!email || !name || !surname || !password) {
    await reply.status(400).send({
      message: 'Email, name, surname, and password are required.',
    });
    return true;
  }

  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    await reply.status(400).send({ message: PASSWORD_TOO_SHORT_MESSAGE });
    return true;
  }

  return false;
}

function createRegisterHandler(fastify: FastifyInstance) {
  return async (
    request: FastifyRequest<{ Body: RegisterRequestBody }>,
    reply: FastifyReply,
  ): Promise<void> => {
    if (await rejectInvalidRegistration(fastify, request, reply)) {
      return;
    }

    try {
      const { email, name, surname, password } = request.body;
      const user = await fastify.authStore.createUser(email, name, surname, password);

      await reply.startSession(user.id);

      const sessionResponse: SessionResponse = {
        authenticated: true,
        user: await toAuthUser(fastify, user),
      };

      await reply.status(201).send(sessionResponse);
    } catch (error) {
      await sendRegistrationError(fastify, reply, error);
    }
  };
}

function createSessionHandler(fastify: FastifyInstance) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const session = request.authenticatedSession;

    if (session === undefined) {
      return;
    }

    const user = await toAuthUser(fastify, {
      id: session.userId,
      email: session.userEmail,
      name: session.userName,
      surname: session.userSurname,
      displayName: session.userDisplayName,
      avatarUrl: session.userAvatarUrl,
      role: session.userRole,
    });

    const sessionResponse: SessionResponse = {
      authenticated: true,
      user,
    };

    await reply.send(sessionResponse);
  };
}

function createMethodsHandler(fastify: FastifyInstance) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const session = request.authenticatedSession;

    if (session === undefined) {
      return;
    }

    const linkedProviders = new Set(
      await fastify.authStore.listLinkedOAuthProviders(session.userId),
    );

    const response: AuthenticationMethodsResponseBody = {
      methods: [
        {
          type: 'password',
          connected: true,
          canDisconnect: false,
        },
        ...OAUTH_PROVIDERS.filter(
          (provider) =>
            fastify.oauthConfiguredProviders.includes(provider) || linkedProviders.has(provider),
        ).map((provider) => {
          const connected = linkedProviders.has(provider);

          return {
            type: 'oauth' as const,
            provider,
            connected,
            canDisconnect: connected,
          };
        }),
      ],
    };

    await reply.send(response);
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function readPasswordChange(
  body: unknown,
): { currentPassword: string; newPassword: string } | undefined {
  const currentPassword =
    typeof body === 'object' && body !== null && 'currentPassword' in body
      ? body.currentPassword
      : undefined;
  const newPassword =
    typeof body === 'object' && body !== null && 'newPassword' in body
      ? body.newPassword
      : undefined;

  if (!isNonEmptyString(currentPassword) || !isNonEmptyString(newPassword)) {
    return undefined;
  }

  return { currentPassword, newPassword };
}

async function evaluatePasswordChange(
  fastify: FastifyInstance,
  sessionUserId: string,
  body: unknown,
): Promise<{ status: number; message: string } | undefined> {
  const passwords = readPasswordChange(body);

  if (passwords === undefined) {
    return { status: 400, message: 'Current and new passwords are required.' };
  }

  if (passwords.newPassword.length < MIN_PASSWORD_LENGTH) {
    return { status: 400, message: PASSWORD_TOO_SHORT_MESSAGE };
  }

  const user = await fastify.authStore.findUserById(sessionUserId);

  if (
    user === undefined ||
    !(await fastify.authStore.verifyPassword(passwords.currentPassword, user.passwordHash)) ||
    !(await fastify.authStore.updatePasswordHash(
      sessionUserId,
      user.passwordHash,
      await hashPasswordAsync(passwords.newPassword),
    ))
  ) {
    return { status: 401, message: 'Current password is incorrect.' };
  }

  return undefined;
}

function createPasswordHandler(fastify: FastifyInstance) {
  return async (
    request: FastifyRequest<{ Body: UpdatePasswordRequestBody }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const session = request.authenticatedSession;

    if (session === undefined) {
      return;
    }

    const failure = await evaluatePasswordChange(fastify, session.userId, request.body);

    if (failure !== undefined) {
      await reply.status(failure.status).send({ message: failure.message });
      return;
    }

    if (request.body.signOutOtherSessions === true) {
      await fastify.authStore.deleteOtherSessions(session.userId, session.token);
    }

    await reply.status(204).send();
  };
}

function createLogoutHandler() {
  return async (_request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    await reply.removeSession();
    await reply.status(204).send();
  };
}

export default function authRoutes(fastify: FastifyInstance, options: AuthRouteOptions = {}) {
  const rateLimitConfig = {
    rateLimit: {
      ...(options.rateLimit ?? DEFAULT_RATE_LIMIT),
      errorResponseBuilder: rateLimitedResponse,
    },
  };

  // shortcut: per-process counters, move to shared store when running more than one instance
  fastify.register(async (limited) => {
    await limited.register(rateLimit, { global: false });
    limited.post<{ Body: LoginRequestBody }>(
      '/api/auth/login',
      { config: rateLimitConfig },
      createLoginHandler(fastify),
    );
    limited.post<{ Body: RegisterRequestBody }>(
      '/api/auth/register',
      { config: rateLimitConfig },
      createRegisterHandler(fastify),
    );
    limited.post<{ Body: UpdatePasswordRequestBody }>(
      '/api/auth/password',
      {
        config: rateLimitConfig,
        preHandler: fastify.requireAuthenticatedSession,
      },
      createPasswordHandler(fastify),
    );
  });
  fastify.get(
    '/api/auth/session',
    {
      preHandler: fastify.requireAuthenticatedSession,
    },
    createSessionHandler(fastify),
  );
  fastify.get(
    '/api/auth/methods',
    {
      preHandler: fastify.requireAuthenticatedSession,
    },
    createMethodsHandler(fastify),
  );
  fastify.post('/api/auth/logout', createLogoutHandler());
}
