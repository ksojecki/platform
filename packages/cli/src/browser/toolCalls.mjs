import { isAbsolute, relative } from 'node:path';

/** The text parts of a tool result, joined into one string. */
export function toolText(result) {
  return (result.content ?? [])
    .filter((item) => item.type === 'text')
    .map((item) => item.text)
    .join('\n');
}

/** Returns the result, or throws with the tool name and the server's message when it reports an error. */
export function assertToolSucceeded(name, result) {
  if (result.isError) {
    throw new Error(`${name} failed: ${toolText(result) || 'no details from the server'}`);
  }
  return result;
}

/** wait_for takes a list of texts, not a single string. */
export function waitForArguments(pageId, text, timeout) {
  return { pageId, text: [text], timeout };
}

/** Writes the screenshot to a file, so large images never come back inline. */
export function screenshotArguments(pageId, filePath) {
  return { pageId, format: 'png', filePath };
}

/** True when the path is the directory itself or lies inside it. */
export function isInsideDirectory(directory, path) {
  const relativePath = relative(directory, path);
  return relativePath === '' || (!relativePath.startsWith('..') && !isAbsolute(relativePath));
}
