import type { AuthUser } from '@ksojecki/platform-shared';
import type { FastifyInstance } from 'fastify';

export async function toAuthUser(
  fastify: FastifyInstance,
  { id, email, name, surname, displayName, role, avatarUrl }: Omit<AuthUser, 'preferredLanguage'>,
): Promise<AuthUser> {
  return {
    id,
    email,
    name,
    surname,
    displayName,
    role,
    avatarUrl,
    preferredLanguage: (await fastify.userSettingsStore.getUserPreferredLanguage(id)) ?? 'en',
  };
}
