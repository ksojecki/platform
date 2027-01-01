import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import databasePlugin from './index';

const DATABASE_PLUGIN_ERROR =
  'databasePlugin requires opts.project with a database backend configuration.';

describe('database plugin', () => {
  afterEach(async () => {
    delete process.env.AUTH_INITIAL_USER_EMAIL;
    delete process.env.AUTH_INITIAL_USER_PASSWORD;
  });

  it('throws an actionable error when project config is missing', async () => {
    const fastify = Fastify();

    try {
      fastify.register(databasePlugin, {
        project: undefined as never,
      });
      await expect(fastify.ready()).rejects.toThrowError(DATABASE_PLUGIN_ERROR);
    } finally {
      await fastify.close();
    }
  });

  it('throws the same actionable error when options are undefined', async () => {
    const fastify = Fastify();

    try {
      await expect(fastify.register(databasePlugin, undefined as never)).rejects.toThrowError(
        DATABASE_PLUGIN_ERROR,
      );
    } finally {
      await fastify.close();
    }
  });
});
