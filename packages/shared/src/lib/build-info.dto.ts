export interface BuildInfo {
  app: string;
  version: string;
  sha: string | null;
  builtAt: string | null;
}

export interface ChangelogEntry {
  version: string;
  body: string;
}
