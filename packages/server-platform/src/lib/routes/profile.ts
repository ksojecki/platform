import {
  AVATAR_CONTENT_TYPES,
  AVATAR_MAX_BYTES,
  PROFILE_NAME_MAX_LENGTH,
  type UpdateProfileRequestBody,
} from '@ksojecki/platform-shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { toAuthUser } from './auth-user';
import { processAvatar } from './avatar-image';
import { sendWebpImage } from './webpImageResponse';

function readProfile(body: unknown): UpdateProfileRequestBody | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  const { name, surname, displayName } = body as Partial<UpdateProfileRequestBody>;
  if (typeof name !== 'string' || typeof surname !== 'string' || typeof displayName !== 'string') {
    return undefined;
  }
  const profile = { name: name.trim(), surname: surname.trim(), displayName: displayName.trim() };
  if (
    profile.displayName.length === 0 ||
    Object.values(profile).some((value) => value.length > PROFILE_NAME_MAX_LENGTH)
  ) {
    return undefined;
  }
  return profile;
}

async function sendProfile(fastify: FastifyInstance, reply: FastifyReply, userId: string) {
  const user = await fastify.authStore.findUserById(userId);
  if (user === undefined) {
    await reply.status(401).send({ message: 'Not authenticated.' });
    return;
  }
  await reply.send(await toAuthUser(fastify, user));
}

export default function profileRoutes(fastify: FastifyInstance) {
  fastify.addContentTypeParser(
    [...AVATAR_CONTENT_TYPES],
    { parseAs: 'buffer', bodyLimit: AVATAR_MAX_BYTES },
    (_request, body, done) => done(null, body),
  );
  const auth = { onRequest: fastify.requireAuthenticatedSession };

  fastify.patch('/api/profile', auth, async (request, reply) => {
    const userId = request.authenticatedSession?.userId;
    if (userId === undefined) {
      return;
    }
    const profile = readProfile(request.body);
    if (profile === undefined) {
      await reply
        .status(400)
        .send({ message: 'Enter a display name and keep each name to 60 characters.' });
      return;
    }
    await fastify.profileStore.updateNames(userId, profile);
    await sendProfile(fastify, reply, userId);
  });

  fastify.put(
    '/api/profile/avatar',
    { ...auth, bodyLimit: AVATAR_MAX_BYTES },
    async (request, reply) => {
      const userId = request.authenticatedSession?.userId;
      if (userId === undefined) {
        return;
      }
      let image: Buffer;
      try {
        if (!Buffer.isBuffer(request.body)) {
          throw new Error('Missing avatar image.');
        }
        image = await processAvatar(request.body);
      } catch {
        await reply.status(415).send({ message: 'Choose a JPEG, PNG, or WebP image.' });
        return;
      }
      await fastify.profileStore.setAvatar(userId, image);
      await sendProfile(fastify, reply, userId);
    },
  );

  fastify.delete('/api/profile/avatar', auth, async (request, reply) => {
    const userId = request.authenticatedSession?.userId;
    if (userId === undefined) {
      return;
    }
    await fastify.profileStore.setAvatar(userId, null);
    await sendProfile(fastify, reply, userId);
  });

  fastify.get<{ Params: { id: string } }>('/api/users/:id/avatar', auth, async (request, reply) => {
    const requesterId = request.authenticatedSession?.userId;
    if (requesterId === undefined) {
      return;
    }
    if (
      fastify.tenancyEnabled &&
      requesterId !== request.params.id &&
      !(await fastify.tenantStore.usersShareTenant(requesterId, request.params.id))
    ) {
      return reply.status(404).send({ message: 'Avatar not found.' });
    }
    const image = await fastify.profileStore.getAvatar(request.params.id);
    return image
      ? sendWebpImage(request, reply, image)
      : reply.status(404).send({ message: 'Avatar not found.' });
  });
}
