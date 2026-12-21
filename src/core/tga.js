// Read and write Targa (.tga) images. Images are { width, height, data } with RGBA bytes, top row first.

const HEADER = 18;

/** Encode as the format the game uses: 32-bit, RLE compressed, top-left origin. */
export function encodeTga({ width, height, data }) {
  const out = new Uint8Array(HEADER + width * height * 5);
  out[2] = 10;
  out[12] = width & 255; out[13] = width >> 8;
  out[14] = height & 255; out[15] = height >> 8;
  out[16] = 32;
  out[17] = 0x28; // 8 alpha bits, top-left origin
  const px = new Uint32Array(data.buffer.slice(data.byteOffset, data.byteOffset + width * height * 4));
  let o = HEADER;
  const put = (i) => {
    const p = i * 4;
    out[o++] = data[p + 2]; out[o++] = data[p + 1]; out[o++] = data[p]; out[o++] = data[p + 3];
  };
  for (let y = 0; y < height; y++) {
    // Packets never cross a row, as the Targa specification asks.
    const end = (y + 1) * width;
    let i = y * width;
    while (i < end) {
      let run = 1;
      while (i + run < end && run < 128 && px[i + run] === px[i]) run++;
      if (run > 1) {
        out[o++] = 0x80 | (run - 1);
        put(i);
        i += run;
      } else {
        const start = i++;
        while (i < end && i - start < 128 && !(i + 1 < end && px[i] === px[i + 1])) i++;
        out[o++] = i - start - 1;
        for (let k = start; k < i; k++) put(k);
      }
    }
  }
  return out.slice(0, o);
}

/** Decode true-colour (16/24/32-bit) and greyscale Targa files, compressed or not. */
export function decodeTga(bytes) {
  if (bytes.length < HEADER) throw new Error('This TGA file is too short.');
  const type = bytes[2];
  const width = bytes[12] | (bytes[13] << 8);
  const height = bytes[14] | (bytes[15] << 8);
  const bits = bytes[16];
  const desc = bytes[17];
  const grey = type === 3 || type === 11;
  const colour = type === 2 || type === 10;
  if (!width || !height || !((grey && bits === 8) || (colour && [16, 24, 32].includes(bits)))) {
    throw new Error(`This kind of TGA file is not supported (type ${type}, ${bits}-bit).`);
  }
  const size = bits / 8;
  const mapBytes = bytes[1] ? (bytes[5] | (bytes[6] << 8)) * Math.ceil(bytes[7] / 8) : 0;
  let s = HEADER + bytes[0] + mapBytes;
  const total = width * height;
  const data = new Uint8ClampedArray(total * 4);
  const flipY = !(desc & 0x20);
  const flipX = !!(desc & 0x10);
  // Some 32-bit files declare no alpha bits; their fourth byte is then meaningless.
  const hasAlpha = bits === 32 && (desc & 15) > 0;

  const store = (n, at) => {
    let x = n % width;
    let y = (n - x) / width;
    if (flipX) x = width - 1 - x;
    if (flipY) y = height - 1 - y;
    const d = (y * width + x) * 4;
    if (size === 1) {
      data[d] = data[d + 1] = data[d + 2] = bytes[at];
      data[d + 3] = 255;
    } else if (size === 2) {
      const v = bytes[at] | (bytes[at + 1] << 8);
      data[d] = (((v >> 10) & 31) * 255) / 31;
      data[d + 1] = (((v >> 5) & 31) * 255) / 31;
      data[d + 2] = ((v & 31) * 255) / 31;
      data[d + 3] = 255;
    } else {
      data[d] = bytes[at + 2];
      data[d + 1] = bytes[at + 1];
      data[d + 2] = bytes[at];
      data[d + 3] = hasAlpha ? bytes[at + 3] : 255;
    }
  };
  const need = (count) => {
    if (s + count > bytes.length) throw new Error('This TGA file is damaged: it ends too early.');
  };

  let n = 0;
  if (type >= 9) {
    while (n < total) {
      need(1);
      const head = bytes[s++];
      const count = Math.min((head & 127) + 1, total - n);
      if (head & 128) {
        need(size);
        for (let k = 0; k < count; k++) store(n++, s);
        s += size;
      } else {
        need(count * size);
        for (let k = 0; k < count; k++, s += size) store(n++, s);
      }
    }
  } else {
    need(total * size);
    for (; n < total; n++, s += size) store(n, s);
  }
  return { width, height, data };
}
