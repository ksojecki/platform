# OAuth 2.0 Integration Guide

The server platform supports OAuth 2.0 sign-in for Google, Apple, Facebook, and Pocket ID (self-hosted OIDC).

## Overview

The OAuth flow uses PKCE for provider authentication and then creates the normal
platform session cookie.

### Architecture

- **Backend (Fastify)**: OAuth plugin entrypoint (`packages/server-platform/src/lib/plugins/oauth/index.ts`) with implementation files in `packages/server-platform/src/lib/plugins/oauth/`
- **Database**: Each application stores OAuth provider credentials in its own PostgreSQL database.
- **Frontend (React)**: OAuth initiation on login page with callback handler
- **Session Management**: Standard session cookie created after OAuth callback

## Setup

### 1. Environment Variables

Configure provider credentials in your `.env` file:

```bash
# Google OAuth 2.0
OAUTH_GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
OAUTH_GOOGLE_CLIENT_SECRET=your-google-client-secret

# Apple Sign In
OAUTH_APPLE_CLIENT_ID=com.yourcompany.appname
OAUTH_APPLE_CLIENT_SECRET=your-apple-key-content
OAUTH_APPLE_TEAM_ID=your-apple-team-id

# Facebook
OAUTH_FACEBOOK_CLIENT_ID=your-facebook-app-id
OAUTH_FACEBOOK_CLIENT_SECRET=your-facebook-app-secret

# Pocket ID (OIDC) requires all three values. Endpoints derive from the issuer.
OAUTH_POCKETID_ISSUER=https://id.example.com
OAUTH_POCKETID_CLIENT_ID=your-pocket-id-client-id
OAUTH_POCKETID_CLIENT_SECRET=your-pocket-id-client-secret

# Optional: offer only these providers (staging uses pocketid), or none.
# Unset offers every provider whose credentials are set.
# OAUTH_PROVIDERS=pocketid

# Base URL for OAuth callbacks
OAUTH_REDIRECT_BASE_URL=http://localhost:3000  # or your production domain
```

### 2. Create OAuth Applications

#### Google

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project
3. Enable Google+ API
4. Create OAuth 2.0 credentials (Web Application)
5. Add redirect URI: `http://localhost:3000/auth/oauth/callback/google`

#### Apple

1. Go to [Apple Developer](https://developer.apple.com/)
2. Create a new App ID with "Sign in with Apple" capability
3. Create a Service ID
4. Create a private key for Sign in with Apple
5. Add redirect URI: `http://localhost:3000/auth/oauth/callback/apple`

#### Facebook

1. Go to [Facebook Developers](https://developers.facebook.com/)
2. Create a new app
3. Add Facebook Login product
4. Configure OAuth redirect URIs: `http://localhost:3000/auth/oauth/callback/facebook`

#### Pocket ID

1. In Pocket ID, open OIDC Clients and add a confidential client with PKCE enabled
2. Add redirect URI: `http://localhost:3000/auth/oauth/callback/pocketid`
3. Optionally restrict it to the user groups that may sign in
4. Linking an existing account by email needs `email_verified: true` in Pocket ID's userinfo, so the user's email must be verified in Pocket ID

## API Endpoints

### Initiate OAuth Authorization

```http
POST /api/auth/oauth/authorize/:provider
```

**Request:**

```json
{
  "provider": "google" | "apple" | "facebook" | "pocketid"
}
```

**Response:**

```json
{
  "authorizationUrl": "https://...",
  "state": "uuid"
}
```

The response also sets an `oauth_state` cookie (HttpOnly, SameSite=Lax, signed, `Secure` in production) holding the state. The PKCE code verifier never leaves the server.

### Handle OAuth Callback

```http
GET /api/auth/oauth/callback/:provider?code=auth_code&state=state_value
```

The backend:

1. Requires the `oauth_state` cookie to match the `state` parameter, then clears the cookie
2. Consumes the state from the `oauth_states` table (single use, 10-minute TTL) and validates the code
3. Exchanges the code for an access token
4. Fetches user information
5. Creates or links the user account (see Email Verification)
6. Creates a session cookie

### Link OAuth Provider to Existing Account

```http
POST /api/auth/oauth/link/:provider
```

Requires authenticated session. Similar flow to authorize endpoint.

### Unlink OAuth Provider

```http
DELETE /api/auth/oauth/link/:provider
```

Requires authenticated session.

## Frontend Integration

### Login Page

The shared login buttons show the providers returned by `GET /api/auth/oauth/available-providers`. The handler accepts the shared provider type, which includes Pocket ID:

```typescript
import type { OAuthProviderType } from '@ksojecki/platform-shared/contracts';
import { initiateOAuth } from './authApi';
import { storeOAuthState } from './storage';

async function handleOAuthLogin(provider: OAuthProviderType) {
  const { authorizationUrl, state } = await initiateOAuth(provider);

  // Stored for bookkeeping only; the server binds the flow to the browser with the cookie
  storeOAuthState(state);

  // Redirect to provider
  window.location.href = authorizationUrl;
}
```

### OAuth Callback Page

The callback page handles the redirect from OAuth providers:

```typescript
// Route: /auth/oauth/callback/:provider?code=...&state=...
export function OAuthCallbackPage() {
  // Automatically processes callback and creates session
}
```

## Database Schema

### oauth_states table

Holds in-flight authorizations (`state`, `provider`, `code_verifier`, `intent`, `redirect_to`, `user_id`, `expires_at`). A row is deleted when it is read by the callback, so each state is single use. Expired rows are purged when a new authorization starts.

### oauth_providers table

```sql
CREATE TABLE oauth_providers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE(provider, provider_user_id)
);
```

## Security Features

1. **PKCE (Proof Key for Code Exchange)**
   - Code verifier generated per authorization
   - SHA256 code challenge sent to provider
   - Verified at token exchange

2. **State Validation**
   - Random state generated per authorization and stored server-side in `oauth_states` with a 10-minute TTL
   - Bound to the initiating browser by the signed `oauth_state` cookie; callbacks without a matching cookie are rejected
   - Consumed atomically on callback, so a state cannot be replayed

3. **Token Storage**
   - Provider access and refresh tokens are used in memory for the code exchange and profile lookup only
   - Not stored in the database (migration `drop_oauth_provider_tokens` removed the columns)

4. **Email Verification**
   - Google, Apple and Pocket ID report `email_verified`; Facebook never does
   - An OAuth login links to an existing account with the same email only when the provider verified that email; otherwise it fails with 403
   - Emails are stored and compared lowercased and trimmed

## Adding a New Provider

### 1. Update Shared Types

Add provider to `packages/shared/src/lib/auth.dto.ts`:

```typescript
export type OAuthProviderType = 'google' | 'apple' | 'facebook' | 'pocketid' | 'new_provider';
```

### 2. Update OAuth Plugin Modules

Add provider configuration in `packages/server-platform/src/lib/plugins/oauth/oauthConfigs.ts` and update OAuth service logic in `packages/server-platform/src/lib/plugins/oauth/service.ts`:

```typescript
const newProviderClientId = process.env.OAUTH_NEW_PROVIDER_CLIENT_ID;
const newProviderClientSecret = process.env.OAUTH_NEW_PROVIDER_CLIENT_SECRET;

if (newProviderClientId && newProviderClientSecret) {
  configs.set('new_provider', {
    provider: 'new_provider',
    clientId: newProviderClientId,
    clientSecret: newProviderClientSecret,
    authorizationEndpoint: 'https://provider.com/oauth/authorize',
    tokenEndpoint: 'https://provider.com/oauth/token',
    userInfoEndpoint: 'https://provider.com/oauth/userinfo',
    redirectUri: `${process.env.OAUTH_REDIRECT_BASE_URL ?? 'http://localhost:3000'}/auth/oauth/callback/new_provider`,
  });
}
```

Implement provider-specific user info parsing in `packages/server-platform/src/lib/plugins/oauth/userInfo.ts` and service wiring in `packages/server-platform/src/lib/plugins/oauth/service.ts`.

### 3. Update Login Page

Add button in `apps/<name>/web/src/app/auth/loginPage.tsx`:

```typescript
<button
  onClick={() => {
    void handleOAuthLogin('new_provider');
  }}
  type="button"
>
  New Provider
</button>
```

### 4. Set Environment Variables

```bash
OAUTH_NEW_PROVIDER_CLIENT_ID=...
OAUTH_NEW_PROVIDER_CLIENT_SECRET=...
```

## Troubleshooting

### "OAuth provider not configured"

- Ensure the provider's environment variables are set and any `OAUTH_PROVIDERS` allowlist includes it
- Server must be restarted after adding environment variables

### "Invalid or expired OAuth state"

- State expires after 10 minutes and can be used only once
- The `oauth_state` cookie is missing or belongs to another flow; check that cookies are enabled and that the callback runs in the same browser that started the flow
- Apple `form_post` callbacks are cross-site POSTs, which SameSite=Lax cookies do not accompany

### "Failed to exchange code for token"

- Verify client ID and secret are correct
- Ensure redirect URI matches provider configuration
- Check provider's token endpoint

### Email auto-linking not working

- Confirm email privacy settings are correct on provider
- Some providers require explicit email sharing permission

## Testing

### Local Testing

1. Set up local OAuth app credentials
2. Use `http://localhost:3000` as redirect base URL
3. Clear browser session storage between tests
4. Check browser console for errors

### Production Considerations

1. Use `https://` for OAUTH_REDIRECT_BASE_URL
2. Ensure provider redirect URIs match exactly
3. Implement email confirmation for security
4. Implement rate limiting on OAuth endpoints
5. Consider adding explicit user confirmation for account linking
