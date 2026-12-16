const text = new TextEncoder();
const movieType = "video/quicktime";

function words(size, values) {
  const data = new Uint8Array(size * values.length);
  const view = new DataView(data.buffer);
  values.forEach((value, index) => {
    if (size === 2) view.setUint16(index * size, value);
    else view.setUint32(index * size, value);
  });
  return data;
}

const u16 = (...values) => words(2, values);
const u32 = (...values) => words(4, values);
const u64 = (value) => u32(Math.floor(value / 2 ** 32), value % 2 ** 32);
const zeros = (length) => new Uint8Array(length);

function atom(type, ...parts) {
  const data = new Blob(parts);
  const name = text.encode(type);
  const header = data.size + 8 <= 0xffffffff
    ? [u32(data.size + 8), name]
    : [u32(1), name, u64(data.size + 16)];
  return new Blob([...header, data]);
}

const matrix = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 1073741824);
const brand = atom("ftyp", text.encode("qt  "), u32(0), text.encode("qt  "));

function validateDimensions(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 1 || height < 1 || width > 65535 || height > 65535) {
    throw new Error("This photo's dimensions cannot be stored in a MOV video.");
  }
}

export function makeMovie(frames, width, height, fps) {
  validateDimensions(width, height);
  if (!frames.length || frames.some((frame) => frame.size === 0 || frame.size > 0xffffffff)) {
    throw new Error("A MOV video needs at least one frame, and each frame must be smaller than 4 GiB.");
  }
  if (!Number.isInteger(fps) || fps < 1 || fps > 60) {
    throw new Error("Enter a frame rate from 1 to 60.");
  }
  const count = frames.length;
  const mvhd = atom("mvhd", u32(0, 0, 0, fps, count, 65536), u16(256),
    zeros(10), matrix, zeros(24), u32(2));
  const tkhd = atom("tkhd", u32(3, 0, 0, 1, 0, count), zeros(16),
    matrix, u32(width * 65536, height * 65536));
  const mdhd = atom("mdhd", u32(0, 0, 0, fps, count), u16(0, 0));
  const handler = (kind, subtype) => atom("hdlr", u32(0), text.encode(kind + subtype), zeros(13));
  const vmhd = atom("vmhd", u32(1), u16(0, 0, 0, 0));
  const dref = atom("dref", u32(0, 1), atom("alis", u32(1)));
  const description = atom("png ", zeros(6), u16(1, 0, 0), zeros(12), u16(width, height),
    u32(72 * 65536, 72 * 65536, 0), u16(1), new Uint8Array([3, 80, 78, 71]), zeros(28), u16(32, 0xffff));

  const mdat = atom("mdat", ...frames);
  const headerSize = mdat.size - frames.reduce((sum, frame) => sum + frame.size, 0);
  const movieHeader = (offset) => {
    const positions = frames.map((frame) => {
      const position = u64(offset);
      offset += frame.size;
      return position;
    });
    const stbl = atom("stbl",
      atom("stsd", u32(0, 1), description),
      atom("stts", u32(0, 1, count, 1)),
      atom("stsc", u32(0, 1, 1, 1, 1)),
      atom("stsz", u32(0, 0, count, ...frames.map((frame) => frame.size))),
      atom("co64", u32(0, count), ...positions));
    const minf = atom("minf", vmhd, handler("dhlr", "alis"), atom("dinf", dref), stbl);
    return atom("moov", mvhd, atom("trak", tkhd, atom("mdia", mdhd, handler("mhlr", "vide"), minf)));
  };
  const moovSize = movieHeader(0).size;
  return new Blob([brand, movieHeader(brand.size + moovSize + headerSize), mdat], { type: movieType });
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});

function pngChunk(type, data = zeros(0)) {
  const name = text.encode(type);
  let crc = 0xffffffff;
  for (const byte of name) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  for (let i = 0; i < data.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ data[i]) & 255];
  return [u32(data.length), name, data, u32(crc ^ 0xffffffff)];
}

export async function pngFrame(image, width, height, signal) {
  validateDimensions(width, height);
  signal.throwIfAborted();
  const canvas = document.createElement("canvas");
  // Tile the canvas so large iPhone photos do not hit Safari's canvas size limit.
  const tileWidth = Math.min(width, 2048);
  const bandHeight = 64;
  canvas.width = tileWidth;
  canvas.height = Math.min(height, bandHeight);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser could not read the photo's pixels.");
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    ...pngChunk("IHDR", new Uint8Array([...u32(width, height), 8, 6, 0, 0, 0])),
  ];
  const stride = width * 4 + 1;
  let y = 0;
  try {
    const rows = new ReadableStream({
      async pull(controller) {
        if (y > 0 && y % (bandHeight * 16) === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        signal.throwIfAborted();
        const rows = Math.min(height - y, bandHeight);
        const band = new Uint8Array(rows * stride);
        for (let x = 0; x < width; x += tileWidth) {
          const columns = Math.min(width - x, tileWidth);
          context.clearRect(0, 0, columns, rows);
          context.drawImage(image, x, y, columns, rows, 0, 0, columns, rows);
          const { data } = context.getImageData(0, 0, columns, rows);
          const rowBytes = columns * 4;
          for (let row = 0; row < rows; row++) {
            band.set(data.subarray(row * rowBytes, (row + 1) * rowBytes), row * stride + x * 4 + 1);
          }
        }
        // PNG's Sub filter predicts each channel from the pixel to its left.
        for (let row = 0; row < rows; row++) {
          const start = row * stride;
          for (let i = start + stride - 1; i >= start + 5; i--) band[i] -= band[i - 4];
          band[start] = 1;
        }
        y += rows;
        controller.enqueue(band);
        if (y === height) controller.close();
      },
    });
    await rows.pipeThrough(new CompressionStream("deflate")).pipeTo(new WritableStream({
      write(data) { parts.push(...pngChunk("IDAT", data)); },
    }), { signal });
    parts.push(...pngChunk("IEND"));
    return new Blob(parts, { type: "image/png" });
  } finally {
    canvas.width = canvas.height = 1;
  }
}
