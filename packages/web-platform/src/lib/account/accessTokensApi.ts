import type {
  CreatePersonalAccessTokenRequestBody,
  CreatePersonalAccessTokenResponseBody,
  PersonalAccessTokensListResponseBody,
  PersonalAccessTokenSummary,
} from '@ksojecki/platform-shared/contracts';
import { JSON_HEADERS, requestJson, requestNoContent } from '../http';

export async function listAccessTokens(): Promise<PersonalAccessTokenSummary[]> {
  const response = await requestJson<PersonalAccessTokensListResponseBody>('/api/auth/tokens');
  return response.tokens;
}

export async function createAccessToken(
  payload: CreatePersonalAccessTokenRequestBody,
): Promise<CreatePersonalAccessTokenResponseBody> {
  return requestJson<CreatePersonalAccessTokenResponseBody>('/api/auth/tokens', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(payload),
  });
}

export async function revokeAccessToken(tokenId: string): Promise<void> {
  await requestNoContent(`/api/auth/tokens/${encodeURIComponent(tokenId)}`, {
    method: 'DELETE',
  });
}
