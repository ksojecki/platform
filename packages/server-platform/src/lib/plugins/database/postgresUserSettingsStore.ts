import type { UserLanguage } from '@ksojecki/platform-shared';
import type { UserSettingsStore } from './types';
import type { PostgresDatabase } from './postgres';

export function createPostgresUserSettingsStore(database: PostgresDatabase): UserSettingsStore {
  return {
    async getUserPreferredLanguage(userId) {
      const { rows } = await database.query<{ preferred_language: UserLanguage }>(
        'SELECT preferred_language FROM user_settings WHERE user_id=$1',
        [userId],
      );
      return rows[0]?.preferred_language;
    },
    async updateUserPreferredLanguage(userId, language) {
      await database.query(
        `INSERT INTO user_settings (user_id,preferred_language) VALUES ($1,$2)
         ON CONFLICT (user_id) DO UPDATE SET preferred_language=EXCLUDED.preferred_language,updated_at=floor(extract(epoch from now()))::bigint`,
        [userId, language],
      );
    },
  };
}
