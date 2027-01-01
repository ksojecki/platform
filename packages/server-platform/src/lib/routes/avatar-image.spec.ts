import { AVATAR_MAX_BYTES } from '@ksojecki/platform-shared';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { processAvatar } from './avatar-image';

function inputImage() {
  return sharp({
    create: { width: 600, height: 400, channels: 3, background: '#259270' },
  });
}

describe('processAvatar', () => {
  it('removes EXIF and GPS from an oriented JPEG and returns a square WebP', async () => {
    const jpeg = await inputImage()
      .jpeg()
      .withExif({
        IFD0: { Orientation: '6', ImageDescription: 'Synthetic camera test' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '50/1 0/1 0/1' },
      })
      .toBuffer();
    expect((await sharp(jpeg).metadata()).exif).toBeDefined();
    const output = await sharp(await processAvatar(jpeg)).metadata();
    expect(output).toMatchObject({ format: 'webp', width: 256, height: 256 });
    expect(output.exif).toBeUndefined();
  });

  it.each(['png', 'webp'] as const)('accepts %s', async (format) => {
    const input = await inputImage().toFormat(format).toBuffer();
    expect((await sharp(await processAvatar(input)).metadata()).format).toBe('webp');
  });

  it('accepts a 48-megapixel camera JPEG below the upload limit', async () => {
    const jpeg = await sharp({
      create: { width: 8000, height: 6000, channels: 3, background: '#259270' },
    })
      .jpeg()
      .toBuffer();

    expect(jpeg.length).toBeLessThan(AVATAR_MAX_BYTES);
    expect(await sharp(await processAvatar(jpeg)).metadata()).toMatchObject({
      format: 'webp',
      width: 256,
      height: 256,
    });
  });

  it('rejects GIFs, PDF bytes, and bodies larger than the cap', async () => {
    await expect(processAvatar(await inputImage().gif().toBuffer())).rejects.toThrow(/format/);
    await expect(processAvatar(Buffer.from('%PDF-1.7'))).rejects.toThrow(/unsupported image/i);
    await expect(processAvatar(Buffer.alloc(AVATAR_MAX_BYTES + 1))).rejects.toThrow(/limit/);
  });
});
