import { describe, expect, test, vi } from 'vitest';

type ToolResult = { isError?: boolean; content: { type: string; text: string }[] };

type ToolCalls = {
  assertToolSucceeded: (name: string, result: ToolResult) => ToolResult;
  isInsideDirectory: (directory: string, path: string) => boolean;
  screenshotArguments: (pageId: number, filePath: string) => object;
  waitForArguments: (pageId: number, text: string, timeout: number) => object;
};

const toolCalls = await vi.importActual<ToolCalls>('./toolCalls.mjs');

describe('tool call helpers', () => {
  test('returns a successful result unchanged', () => {
    const result = { content: [{ type: 'text', text: 'ok' }] };

    expect(toolCalls.assertToolSucceeded('wait_for', result)).toBe(result);
  });

  test('throws with the tool name and the server message on isError', () => {
    const result = {
      isError: true,
      content: [{ type: 'text', text: 'Timed out waiting for text' }],
    };

    expect(() => toolCalls.assertToolSucceeded('wait_for', result)).toThrow(
      'wait_for failed: Timed out waiting for text',
    );
  });

  test('still throws when the server sends no details', () => {
    expect(() => toolCalls.assertToolSucceeded('click', { isError: true, content: [] })).toThrow(
      'click failed: no details from the server',
    );
  });

  test('sends wait_for a list of texts', () => {
    expect(toolCalls.waitForArguments(3, 'Saved', 15000)).toEqual({
      pageId: 3,
      text: ['Saved'],
      timeout: 15000,
    });
  });

  test('asks take_screenshot for a PNG file instead of inline data', () => {
    expect(toolCalls.screenshotArguments(3, '/work/shot.png')).toEqual({
      pageId: 3,
      format: 'png',
      filePath: '/work/shot.png',
    });
  });

  test('tells whether a path lies inside the workspace', () => {
    expect(toolCalls.isInsideDirectory('/work', '/work/tmp/shot.png')).toBe(true);
    expect(toolCalls.isInsideDirectory('/work', '/work')).toBe(true);
    expect(toolCalls.isInsideDirectory('/work', '/elsewhere/shot.png')).toBe(false);
    expect(toolCalls.isInsideDirectory('/work', '/work-other/shot.png')).toBe(false);
  });
});
