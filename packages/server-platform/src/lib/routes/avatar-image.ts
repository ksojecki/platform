import { AVATAR_MAX_BYTES } from '@ksojecki/platform-shared';
import sharp from 'sharp';

const AVATAR_SIZE = 256;
const MAX_INPUT_PIXELS = 64_000_000;

export async function processAvatar(input: Buffer): Promise<Buffer> {
  if (input.length > AVATAR_MAX_BYTES) {
    throw new Error('Avatar exceeds the upload limit.');
  }

  const image = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS });
  const { format } = await image.metadata();
  if (format !== 'jpeg' && format !== 'png' && format !== 'webp') {
    throw new Error('Unsupported avatar image format.');
  }

  return image
    .rotate()
    .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover' })
    .webp({ quality: 82 })
    .toBuffer();
}
