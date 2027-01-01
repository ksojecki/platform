import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface GeneratorTree {
  exists(filePath: string): boolean;
  read(filePath: string, encoding?: 'utf-8'): string | undefined;
  write(filePath: string, content: string): void;
}

export class FilesystemTree implements GeneratorTree {
  private readonly root: string;

  constructor(root = process.cwd()) {
    this.root = root;
  }

  exists(filePath: string): boolean {
    return existsSync(path.join(this.root, filePath));
  }

  read(filePath: string): string | undefined {
    try {
      return readFileSync(path.join(this.root, filePath), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return undefined;
      }
      throw error;
    }
  }

  write(filePath: string, content: string): void {
    const destination = path.join(this.root, filePath);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, content);
  }
}

export function joinPathFragments(...parts: string[]): string {
  return path.posix.join(...parts);
}

export function updateJson<T extends Record<string, unknown>>(
  tree: GeneratorTree,
  filePath: string,
  update: (value: T) => T,
): void {
  const content = tree.read(filePath);
  if (content === undefined) {
    throw new Error(`Cannot update missing file: ${filePath}`);
  }
  const value = JSON.parse(content) as T;
  tree.write(filePath, `${JSON.stringify(update(value), null, 2)}\n`);
}

export function names(value: string): { fileName: string; propertyName: string } {
  const words = value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
  const fileName = words.join('-');
  const propertyName = words
    .map((word, index) => (index === 0 ? word : `${word[0]?.toUpperCase()}${word.slice(1)}`))
    .join('');
  return { fileName, propertyName };
}
