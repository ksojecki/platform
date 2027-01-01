// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './Markdown';

describe('renderMarkdown', () => {
  it('renders headings, wrapped paragraphs and ordered lists', () => {
    render(
      <>
        {renderMarkdown(
          [
            '# Title',
            '',
            'First line',
            'second line',
            '',
            '1. One',
            '2. Two',
            '',
            '## Section',
          ].join('\n'),
        )}
      </>,
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Title' })).toBeTruthy();
    expect(screen.getByText('First line second line')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['One', 'Two']);
    expect(screen.getByRole('heading', { level: 3, name: 'Section' })).toBeTruthy();
  });
});
