import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { registerPostgresTestDatabase } from './postgres-test-helper.test-utils';

describe.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)(
  'PostgreSQL database isolation',
  () => {
    it('keeps seeded and created users isolated across schemas', async () => {
      const serverA = Fastify();
      const serverB = Fastify();
      try {
        await registerPostgresTestDatabase(serverA, 'project-a');
        await registerPostgresTestDatabase(serverB, 'project-b');
        expect(await serverA.authStore.findUserByEmail('admin@example.test')).toBeDefined();
        expect(await serverB.authStore.findUserByEmail('admin@example.test')).toBeDefined();
        await serverA.authStore.createUser(
          'alice@example.invalid',
          'Alice',
          'Example',
          'secret123',
        );
        expect(await serverA.authStore.findUserByEmail('alice@example.invalid')).toBeDefined();
        expect(await serverB.authStore.findUserByEmail('alice@example.invalid')).toBeUndefined();
      } finally {
        await serverA.close();
        await serverB.close();
      }
    });
  },
);
