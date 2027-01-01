import type { PersonalAccessTokenScope } from '@ksojecki/platform-shared';

export interface OAuthAuthorizeContext {
  clientId: string;
  clientName: string;
  redirectUri: string;
  redirectHost: string;
  scopes: PersonalAccessTokenScope[];
  state: string | null;
}

export interface OAuthAuthorizeErrorBody {
  error?: string;
  error_description?: string;
  canRedirect?: boolean;
}

export type FetchAuthorizeContextResult =
  | { ok: true; context: OAuthAuthorizeContext }
  | { ok: false; errorCode: string | undefined; description: string | undefined };

export async function fetchOAuthAuthorizeContext(
  search: string,
  signal?: AbortSignal,
): Promise<FetchAuthorizeContextResult> {
  const response = await fetch(`/api/oauth/authorize/context${search}`, {
    credentials: 'include',
    signal,
  });
  const body = (await response.json().catch(() => undefined)) as
    | (OAuthAuthorizeContext & OAuthAuthorizeErrorBody)
    | undefined;
  if (!response.ok || !body || typeof body.clientId !== 'string') {
    return {
      ok: false,
      errorCode: body?.error,
      description: body?.error_description,
    };
  }
  return { ok: true, context: body };
}

export interface SubmitOAuthDecisionInput {
  search: string;
  decision: 'approve' | 'deny';
}

const DECISION_QUERY_KEYS = [
  'client_id',
  'redirect_uri',
  'response_type',
  'scope',
  'state',
  'code_challenge',
  'code_challenge_method',
] as const;

function buildDecisionPayload(
  input: SubmitOAuthDecisionInput,
): Record<string, string | undefined> | undefined {
  const params = new URLSearchParams(input.search);
  const payload: Record<string, string | undefined> = { decision: input.decision };
  for (const key of DECISION_QUERY_KEYS) {
    const values = params.getAll(key);
    if (values.length > 1) {
      return undefined;
    }
    payload[key] = values[0];
  }
  return payload;
}

export async function submitOAuthAuthorizeDecision(
  input: SubmitOAuthDecisionInput,
): Promise<{ ok: true; redirectTo: string } | { ok: false }> {
  const payload = buildDecisionPayload(input);
  if (!payload) {
    return { ok: false };
  }
  const response = await fetch('/api/oauth/authorize/decision', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await response.json().catch(() => undefined)) as
    | { redirectTo?: string }
    | undefined;
  if (!response.ok || typeof body?.redirectTo !== 'string') {
    return { ok: false };
  }
  return { ok: true, redirectTo: body.redirectTo };
}
