export interface ChangelogEntry {
  version: string;
  body: string;
}

const VERSION_HEADING = /^## (\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\s*$/;

interface ChangelogSection {
  version: string;
  lines: string[];
}

function toEntry(section: ChangelogSection): ChangelogEntry {
  return { version: section.version, body: section.lines.join('\n').trim() };
}

/** Splits a changesets CHANGELOG.md on `## <semver>` headings, keeping file order (newest first). */
export function parseChangelog(markdown: string): ChangelogEntry[] {
  const sections: ChangelogSection[] = [];

  for (const line of markdown.split(/\r?\n/)) {
    const heading = VERSION_HEADING.exec(line);
    if (heading) {
      sections.push({ version: heading[1], lines: [] });
    } else {
      sections.at(-1)?.lines.push(line);
    }
  }

  return sections.map(toEntry).filter((entry) => entry.body.length > 0);
}
