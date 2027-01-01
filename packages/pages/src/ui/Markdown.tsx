import type { ReactElement } from 'react';
import { Heading } from '@ksojecki/purpose-ui/typography';

type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] };

type LineKind =
  | { kind: 'blank' }
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'list'; text: string }
  | { kind: 'paragraph'; text: string };

interface MarkdownParseState {
  blocks: MarkdownBlock[];
  listItems: string[];
  paragraphLines: string[];
}

export function renderMarkdown(contentMd: string): ReactElement[] {
  return parseMarkdownBlocks(contentMd).map((block, index) => renderBlock(block, index));
}

function parseMarkdownBlocks(contentMd: string): MarkdownBlock[] {
  const state: MarkdownParseState = { blocks: [], listItems: [], paragraphLines: [] };

  for (const line of contentMd.split('\n')) {
    consumeLine(state, classifyLine(line.trim()));
  }

  flushParagraph(state);
  flushList(state);

  return state.blocks;
}

function classifyLine(trimmed: string): LineKind {
  if (trimmed.length === 0) {
    return { kind: 'blank' };
  }

  const heading = matchHeading(trimmed);

  if (heading !== null) {
    return heading;
  }

  if (isOrderedListLine(trimmed)) {
    return { kind: 'list', text: stripListMarker(trimmed) };
  }

  return { kind: 'paragraph', text: trimmed };
}

function matchHeading(trimmed: string): Extract<LineKind, { kind: 'heading' }> | null {
  if (trimmed.startsWith('# ')) {
    return { kind: 'heading', level: 1, text: trimmed.slice(2).trim() };
  }

  if (trimmed.startsWith('## ')) {
    return { kind: 'heading', level: 2, text: trimmed.slice(3).trim() };
  }

  if (trimmed.startsWith('### ')) {
    return { kind: 'heading', level: 3, text: trimmed.slice(4).trim() };
  }

  return null;
}

function isOrderedListLine(trimmed: string): boolean {
  return /^\d+\.\s+/.test(trimmed);
}

function stripListMarker(trimmed: string): string {
  return trimmed.replace(/^\d+\.\s+/, '');
}

function consumeLine(state: MarkdownParseState, line: LineKind): void {
  switch (line.kind) {
    case 'blank':
      flushAll(state);
      return;
    case 'heading':
      flushAll(state);
      state.blocks.push({ type: 'heading', level: line.level, text: line.text });
      return;
    case 'list':
      flushParagraph(state);
      state.listItems.push(line.text);
      return;
    case 'paragraph':
      flushList(state);
      state.paragraphLines.push(line.text);
  }
}

function flushAll(state: MarkdownParseState): void {
  flushParagraph(state);
  flushList(state);
}

function flushParagraph(state: MarkdownParseState): void {
  if (state.paragraphLines.length === 0) {
    return;
  }

  state.blocks.push({
    type: 'paragraph',
    text: state.paragraphLines.join(' '),
  });
  state.paragraphLines = [];
}

function flushList(state: MarkdownParseState): void {
  if (state.listItems.length === 0) {
    return;
  }

  state.blocks.push({
    type: 'list',
    items: state.listItems,
  });
  state.listItems = [];
}

function renderBlock(block: MarkdownBlock, index: number): ReactElement {
  if (block.type === 'heading') {
    return (
      <Heading key={`heading-${String(index)}`} level={toHeadingLevel(block.level)}>
        {block.text}
      </Heading>
    );
  }

  if (block.type === 'list') {
    return (
      <ol className="list-decimal pl-5" key={`list-${String(index)}`}>
        {block.items.map((item, itemIndex) => (
          <li key={`list-item-${String(index)}-${String(itemIndex)}`}>{item}</li>
        ))}
      </ol>
    );
  }

  return (
    <p className="leading-relaxed" key={`paragraph-${String(index)}`}>
      {block.text}
    </p>
  );
}

function toHeadingLevel(level: 1 | 2 | 3) {
  switch (level) {
    case 1:
      return 2;
    case 2:
      return 3;
    case 3:
      return 4;
  }
  return 4;
}
