import { QueryClient } from '@tanstack/react-query';

export function createPlatformQueryClient() {
  return new QueryClient();
}
