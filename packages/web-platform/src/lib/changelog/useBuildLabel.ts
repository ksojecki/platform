import type { BuildInfo } from '@ksojecki/platform-shared/contracts';
import { useLatestData } from '../hooks/useLatestData';
import { getBuildInfo } from './buildInfoApi';

const SHORT_SHA_LENGTH = 7;

export function formatBuildLabel(info: BuildInfo): string {
  const base = `v${info.version}`;

  return info.sha ? `${base} (${info.sha.slice(0, SHORT_SHA_LENGTH)})` : base;
}

/** Returns the footer build label, or null while loading or when the request failed. */
export function useBuildLabel(): string | null {
  const { data } = useLatestData(getBuildInfo, []);

  return data === null ? null : formatBuildLabel(data);
}
