# Releasing

All five packages share one version and are released together.

## How a release happens

1. Every change to a package lands with a changeset (`pnpm changeset`).
2. On each push to `main`, the [release workflow](../.github/workflows/release.yml) opens or updates the **Version packages** PR.
3. Merging that PR releases: the workflow runs the checks in a job with no publish credentials, then builds and publishes the packages to npm, and creates the `v<version>` tag and GitHub release. If a check fails, nothing is published or tagged.

Only a version set by a merged Version packages PR is released, and prereleases are refused.

## One-time setup (repository owner)

1. Create the `npm` environment and limit it to `main`.
2. Install a GitHub App on the repository with read and write access to contents and pull requests. Store its ID and key as the secrets `RELEASE_APP_ID` and `RELEASE_APP_PRIVATE_KEY`.
3. For the first publish only, add the secret `NPM_CI_PUBLISH`: an npm token that may create packages in the `@ksojecki` scope.
4. After the first release, add a trusted publisher to each of the five packages on npm (this repository, workflow `release.yml`, environment `npm`).
5. Delete the `NPM_CI_PUBLISH` secret and revoke the token.
6. In branch protection for `main`, require the `ci` check.

## Recovering from a partial publish

Re-run the failed jobs of that release run. Versions already on npm are skipped, so only the missing packages are published.

If the fix needs a new commit, a push can finish the release only while nothing outside `.github`, `.changeset` and `openspec` changed since the Version packages merge, and no changesets are pending. Otherwise publish by hand from the versioned commit, or release a new version through a new changeset.

To see what would be published, without publishing:

```sh
pnpm run build
node scripts/publish-packages.mjs --dry-run
```
