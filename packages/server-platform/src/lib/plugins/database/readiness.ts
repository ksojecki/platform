import type { ServerPlatformPostgresDatabase } from '../../contracts/plugin.contract';

export async function probeDatabase(database: ServerPlatformPostgresDatabase): Promise<void> {
  await database.probe();
}
