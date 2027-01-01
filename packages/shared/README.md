# @ksojecki/platform-shared

Contracts (auth, tenant, user settings, build info) and workspace configuration shared by the server, web and CLI packages of the [Ksojecki platform](https://github.com/ksojecki/platform).

Requires Node.js 26.

## Install

```sh
npm install @ksojecki/platform-shared
```

## Usage

```ts
import { isLoopbackHostname, loadProjectEnv } from '@ksojecki/platform-shared';
import type { AuthUser } from '@ksojecki/platform-shared/contracts';

// Loads .env and .env.local without overriding variables that are already set.
loadProjectEnv('my-app');

export function describeUser(user: AuthUser, host: string): string {
  return `${user.displayName} (${isLoopbackHostname(host) ? 'local' : 'remote'})`;
}
```

`@ksojecki/platform-shared/contracts` does not read the file system, so it is safe in a browser bundle. The root entry does.

## Links

- [Repository](https://github.com/ksojecki/platform) and [releases](https://github.com/ksojecki/platform/releases)
- [Licence: MIT](https://github.com/ksojecki/platform/blob/main/LICENSE)
