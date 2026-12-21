// Turn files into { width, height, data } images.

import { decodeTga } from '../core/tga.js';

const MAX_PIXELS = 60e6;

export async function decodePicture(bytes, name) {
  if (/\.tga$/i.test(name)) return decodeTga(bytes);
  let bitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes]), { colorSpaceConversion: 'none' });
  } catch {
    throw new Error(`${name} could not be opened as a picture.`);
  }
  const { width, height } = bitmap;
  if (width * height > MAX_PIXELS) throw new Error(`${name} is too large (${width} x ${height}).`);
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/** Show an image on a canvas at its own size. */
export function paint(canvas, image) {
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d').putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
}
