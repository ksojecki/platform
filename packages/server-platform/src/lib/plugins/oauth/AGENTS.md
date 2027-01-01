## Authentication and OAuth

- Provider credentials use `OAUTH_GOOGLE_*`, `OAUTH_APPLE_*`, `OAUTH_FACEBOOK_*`, and `OAUTH_POCKETID_*` (`ISSUER`, `CLIENT_ID`, `CLIENT_SECRET`; endpoints derive from the issuer). `OAUTH_REDIRECT_BASE_URL` must match provider configuration; local development falls back to the selected project's localhost URL.
- `OAUTH_PROVIDERS` (comma-separated, or `none`) limits the offered providers even when credentials are set; staging uses `pocketid`. Unknown names fail at startup. Unset keeps every provider with credentials.
- OAuth uses PKCE. The state (with its code verifier) lives in the `oauth_states` table: single use, 10-minute TTL, bound to the browser by the signed `oauth_state` cookie. Tokens stay server-side; the callback creates a standard session cookie.
- Email links to an existing account require a provider-verified email (`emailVerified` on `OAuthUserInfo`); Facebook always reports false, so it cannot create accounts; it only logs in or links where a provider link already exists. Unverified emails never create an account.
- When adding a provider, update the shared provider type, config, service, user mapping, PKCE support as needed, routes for non-standard flows, and the login/register controls in the web app.
