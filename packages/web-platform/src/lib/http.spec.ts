import { describe, expect, it } from 'vitest';
import { parseErrorMessage } from './http';

describe('parseErrorMessage', () => {
  it.each([
    ['malformed JSON', new Response('{', { status: 500 })],
    ['an invalid message', Response.json({ message: '' }, { status: 500 })],
  ])('returns the generic fallback for %s', async (_label, response) => {
    await expect(parseErrorMessage(response)).resolves.toBe('Unexpected server error.');
  });
});
