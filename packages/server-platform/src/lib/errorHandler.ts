import type { FastifyInstance, FastifyReply } from 'fastify';

/** Logs the error, then sends the JSON error body. */
export async function logAndSendError(
  fastify: FastifyInstance,
  reply: FastifyReply,
  error: unknown,
  statusCode: number,
  message: string,
): Promise<void> {
  fastify.log.error(error);
  await reply.status(statusCode).send({ message });
}
