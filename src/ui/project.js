// Project files: all settings of a card, so it can be changed again later.

import { packMask, unpackMask } from '../core/cutout.js';

async function toPng(image) {
  const canvas = new OffscreenCanvas(image.width, image.height);
  canvas.getContext('2d').putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}
export { toPng };

export async function writeProject(editor, target) {
  const { image, picture, mask, state } = editor;
  const project = {
    app: 'unit-card-maker',
    version: 1,
    picture: { ...picture, width: image.width, height: image.height },
    target,
    state,
    mask: mask.every((v) => v === 255) ? null : packMask(mask),
  };
  // A pasted picture exists nowhere else, so it is stored in the project itself.
  if (!picture.path) project.picture.png = (await toPng(image)).toBase64();
  return JSON.stringify(project);
}

export function readProject(text) {
  let project;
  try { project = JSON.parse(text); } catch { project = null; }
  if (project?.app !== 'unit-card-maker' || !project.picture) throw new Error('This is not a Unit Card Maker project.');
  if (project.version > 1) throw new Error('This project was made with a newer version of Unit Card Maker.');
  const { picture } = project;
  return {
    ...project,
    embedded: picture.png ? Uint8Array.fromBase64(picture.png) : null,
    maskFor(image) {
      if (image.width !== picture.width || image.height !== picture.height) {
        throw new Error(`This picture has another size than the one in the project (${picture.width} x ${picture.height}).`);
      }
      return project.mask ? unpackMask(project.mask, image.width * image.height) : null;
    },
  };
}
