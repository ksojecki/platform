import type { UpdateProfileRequestBody } from '@ksojecki/platform-shared';
import type { PostgresDatabase } from './postgres';

export function createPostgresProfileStore(database: PostgresDatabase) {
  return {
    async updateNames(userId: string, profile: UpdateProfileRequestBody): Promise<void> {
      await database.query(
        'UPDATE users SET first_name=$2, last_name=$3, display_name=$4 WHERE id=$1',
        [userId, profile.name, profile.surname, profile.displayName],
      );
    },
    async setAvatar(userId: string, image: Buffer | null): Promise<void> {
      await database.query(
        `INSERT INTO user_avatars (user_id, image, updated_at) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET
           image = EXCLUDED.image,
           updated_at = GREATEST(user_avatars.updated_at + 1, EXCLUDED.updated_at)`,
        [userId, image, Date.now()],
      );
    },
    async getAvatar(userId: string): Promise<Buffer | null | undefined> {
      const { rows } = await database.query<{ image: Buffer | null }>(
        'SELECT image FROM user_avatars WHERE user_id=$1',
        [userId],
      );
      return rows[0]?.image;
    },
    async hasAvatarRecord(userId: string): Promise<boolean> {
      const { rows } = await database.query<{ present: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM user_avatars WHERE user_id=$1) AS present',
        [userId],
      );
      return rows[0]?.present ?? false;
    },
    async importAvatar(userId: string, image: Buffer): Promise<void> {
      await database.query(
        `INSERT INTO user_avatars (user_id, image, updated_at) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO NOTHING`,
        [userId, image, Date.now()],
      );
    },
  };
}

declare module 'fastify' {
  interface FastifyInstance {
    profileStore: ReturnType<typeof createPostgresProfileStore>;
  }
}
