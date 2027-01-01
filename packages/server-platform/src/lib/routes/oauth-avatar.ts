import { get } from 'node:https';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import { AVATAR_CONTENT_TYPES, AVATAR_MAX_BYTES } from '@ksojecki/platform-shared';
import type { FastifyInstance } from 'fastify';
import { processAvatar } from './avatar-image';
import { isPublicAvatarAddress, lookupPublicAvatarAddress } from './avatar-remote-address';

const DOWNLOAD_TIMEOUT_MS = 5_000;
const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

function requestAvatar(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (isIP(host) !== 0 && !isPublicAvatarAddress(host))
  ) {
    throw new Error('Avatar URL must be public HTTPS.');
  }

  return new Promise((resolve, reject) => {
    get(
      url,
      {
        agent: false,
        lookup: lookupPublicAvatarAddress,
        signal,
        headers: { Accept: AVATAR_CONTENT_TYPES.join(', ') },
      },
      resolve,
    ).once('error', reject);
  });
}

async function readAvatar(response: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of response) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > AVATAR_MAX_BYTES) {
      throw new Error('Provider avatar exceeds the upload limit.');
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, bytes);
}

export async function downloadOAuthAvatar(
  url: URL,
  signal: AbortSignal,
  remainingRedirects = MAX_REDIRECTS,
): Promise<Buffer> {
  const response = await requestAvatar(url, signal);
  try {
    const status = response.statusCode ?? 0;
    if (REDIRECT_STATUSES.includes(status) && response.headers.location && remainingRedirects > 0) {
      response.destroy();
      return downloadOAuthAvatar(
        new URL(response.headers.location, url),
        signal,
        remainingRedirects - 1,
      );
    }
    if (status !== 200) {
      throw new Error('Provider avatar download failed.');
    }
    return await readAvatar(response);
  } finally {
    response.destroy();
  }
}

export async function importOAuthAvatar(fastify: FastifyInstance, userId: string, picture: string) {
  try {
    if (await fastify.profileStore.hasAvatarRecord(userId)) {
      return;
    }
    const downloaded = await downloadOAuthAvatar(
      new URL(picture),
      AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    );
    await fastify.profileStore.importAvatar(userId, await processAvatar(downloaded));
  } catch {
    fastify.log.warn('Could not import the OAuth profile picture.');
  }
}
