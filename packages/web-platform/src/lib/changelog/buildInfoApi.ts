import type { BuildInfo, ChangelogEntry } from '@ksojecki/platform-shared/contracts';
import { requestJson } from '../http';

export function getBuildInfo(): Promise<BuildInfo> {
  return requestJson<BuildInfo>('/api/version');
}

export function getChangelog(): Promise<ChangelogEntry[]> {
  return requestJson<ChangelogEntry[]>('/api/changelog');
}
