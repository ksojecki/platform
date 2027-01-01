import type { PostgresMigration } from './migrations-state';

/** Core authentication and user-settings schema required by the platform runtime. */
export const platformPostgresMigrations: readonly PostgresMigration[] = [
  {
    scope: 'platform',
    version: 1,
    name: 'create_core_auth_schema',
    sql: `
      CREATE TABLE users (
        id text PRIMARY KEY,
        email text NOT NULL UNIQUE,
        password_hash text NOT NULL,
        first_name text NOT NULL DEFAULT '',
        last_name text NOT NULL DEFAULT '',
        display_name text NOT NULL,
        role text NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
        created_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (created_at >= 0)
      );

      CREATE TABLE sessions (
        token text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at bigint NOT NULL CHECK (expires_at >= 0),
        created_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (created_at >= 0)
      );
      CREATE INDEX idx_sessions_expires_at ON sessions(expires_at);

      CREATE TABLE oauth_providers (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider text NOT NULL,
        provider_user_id text NOT NULL,
        access_token text NOT NULL,
        refresh_token text,
        access_token_expires_at bigint NOT NULL CHECK (access_token_expires_at >= 0),
        created_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (created_at >= 0),
        UNIQUE (provider, provider_user_id),
        UNIQUE (user_id, provider)
      );
      CREATE INDEX idx_oauth_providers_user_id ON oauth_providers(user_id);

      CREATE TABLE user_settings (
        user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        preferred_language text NOT NULL DEFAULT 'en'
          CHECK (preferred_language IN ('en', 'pl')),
        created_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (created_at >= 0),
        updated_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (updated_at >= 0)
      );

      CREATE FUNCTION create_default_user_settings() RETURNS trigger AS $$
      BEGIN
        INSERT INTO user_settings (user_id, preferred_language)
        VALUES (NEW.id, 'en')
        ON CONFLICT (user_id) DO NOTHING;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
      SET search_path FROM CURRENT;

      CREATE TRIGGER trg_user_settings_on_user_insert
      AFTER INSERT ON users
      FOR EACH ROW EXECUTE FUNCTION create_default_user_settings();
    `,
  },
  {
    scope: 'platform',
    version: 2,
    name: 'normalize_user_email_case',
    // Fails loudly instead of merging accounts when two emails differ only by case or whitespace.
    sql: `
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM users GROUP BY lower(trim(email)) HAVING count(*) > 1
        ) THEN
          RAISE EXCEPTION 'Cannot normalize users.email: case-insensitive duplicate emails exist';
        END IF;
      END $$;

      UPDATE users SET email = lower(trim(email)) WHERE email <> lower(trim(email));

      CREATE UNIQUE INDEX idx_users_email_lower ON users (lower(email));
    `,
  },
  {
    scope: 'platform',
    version: 3,
    name: 'create_oauth_states',
    sql: `
      CREATE TABLE oauth_states (
        state text PRIMARY KEY,
        provider text NOT NULL,
        code_verifier text NOT NULL,
        intent text NOT NULL CHECK (intent IN ('login', 'link')),
        redirect_to text NOT NULL,
        user_id text REFERENCES users(id) ON DELETE CASCADE,
        expires_at bigint NOT NULL CHECK (expires_at >= 0)
      );
      CREATE INDEX idx_oauth_states_expires_at ON oauth_states(expires_at);
    `,
  },
  {
    scope: 'platform',
    version: 4,
    name: 'drop_oauth_provider_tokens',
    sql: `
      ALTER TABLE oauth_providers
        DROP COLUMN access_token,
        DROP COLUMN refresh_token,
        DROP COLUMN access_token_expires_at;
    `,
  },
  {
    scope: 'platform',
    version: 5,
    name: 'create_user_avatars',
    sql: `
      CREATE TABLE user_avatars (
        user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        image bytea,
        updated_at bigint NOT NULL
      );
    `,
  },
  {
    scope: 'platform',
    version: 6,
    name: 'create_tenants_schema',
    sql: `
      CREATE TABLE tenants (
        id text PRIMARY KEY,
        kind text NOT NULL CHECK (kind IN ('personal', 'shared')),
        name text NOT NULL,
        owner_user_id text REFERENCES users(id) ON DELETE CASCADE,
        created_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (created_at >= 0),
        updated_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (updated_at >= 0)
      );
      CREATE UNIQUE INDEX idx_tenants_personal_owner
        ON tenants (owner_user_id)
        WHERE kind = 'personal';

      CREATE TABLE tenant_memberships (
        tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
        created_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (created_at >= 0),
        updated_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (updated_at >= 0),
        PRIMARY KEY (tenant_id, user_id)
      );
      CREATE INDEX idx_tenant_memberships_user_id ON tenant_memberships(user_id);

      CREATE TABLE tenant_invitations (
        id text PRIMARY KEY,
        tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        token_hash text NOT NULL UNIQUE,
        role text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
        email text,
        invited_by_user_id text REFERENCES users(id) ON DELETE SET NULL,
        expires_at bigint NOT NULL CHECK (expires_at >= 0),
        accepted_at bigint CHECK (accepted_at IS NULL OR accepted_at >= 0),
        accepted_by_user_id text REFERENCES users(id) ON DELETE SET NULL,
        revoked_at bigint CHECK (revoked_at IS NULL OR revoked_at >= 0),
        created_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (created_at >= 0)
      );
      CREATE INDEX idx_tenant_invitations_tenant_id ON tenant_invitations(tenant_id);
    `,
  },
  {
    scope: 'platform',
    version: 7,
    name: 'create_personal_access_tokens',
    sql: `
      CREATE TABLE personal_access_tokens (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name text NOT NULL,
        token_hash text NOT NULL UNIQUE,
        token_prefix text NOT NULL,
        scopes text[] NOT NULL CHECK (cardinality(scopes) > 0),
        created_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (created_at >= 0),
        expires_at bigint NOT NULL CHECK (expires_at >= 0),
        last_used_at bigint CHECK (last_used_at IS NULL OR last_used_at >= 0),
        revoked_at bigint CHECK (revoked_at IS NULL OR revoked_at >= 0)
      );
      CREATE INDEX idx_personal_access_tokens_user_id ON personal_access_tokens(user_id);
    `,
  },
  {
    scope: 'platform',
    version: 8,
    name: 'create_oauth_server_tables',
    sql: `
      CREATE TABLE oauth_clients (
        client_id text PRIMARY KEY,
        client_name text NOT NULL,
        redirect_uris jsonb NOT NULL CHECK (jsonb_typeof(redirect_uris) = 'array'),
        created_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (created_at >= 0)
      );

      CREATE TABLE oauth_codes (
        code_hash text PRIMARY KEY,
        client_id text NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        redirect_uri text NOT NULL,
        scopes text[] NOT NULL CHECK (cardinality(scopes) > 0),
        code_challenge text NOT NULL,
        expires_at bigint NOT NULL CHECK (expires_at >= 0),
        consumed_at bigint CHECK (consumed_at IS NULL OR consumed_at >= 0)
      );
      CREATE INDEX idx_oauth_codes_expires_at ON oauth_codes(expires_at);
      CREATE INDEX idx_oauth_codes_user_id ON oauth_codes(user_id);

      CREATE TABLE oauth_tokens (
        token_id text PRIMARY KEY,
        family_id text NOT NULL,
        client_id text NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        scopes text[] NOT NULL CHECK (cardinality(scopes) > 0),
        access_token_hash text NOT NULL UNIQUE,
        access_expires_at bigint NOT NULL CHECK (access_expires_at >= 0),
        refresh_token_hash text NOT NULL UNIQUE,
        refresh_expires_at bigint NOT NULL CHECK (refresh_expires_at >= 0),
        rotated_at bigint CHECK (rotated_at IS NULL OR rotated_at >= 0),
        revoked_at bigint CHECK (revoked_at IS NULL OR revoked_at >= 0),
        created_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
          CHECK (created_at >= 0)
      );
      CREATE INDEX idx_oauth_tokens_family_id ON oauth_tokens(family_id);
      CREATE INDEX idx_oauth_tokens_user_id ON oauth_tokens(user_id);
      CREATE INDEX idx_oauth_tokens_client_id ON oauth_tokens(client_id);
    `,
  },
];
