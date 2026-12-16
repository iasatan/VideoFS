const text = new TextEncoder();
const codecBoxes = { avc1: "avcC", hvc1: "hvcC", av01: "av1C" };
const compatibleBrands = (codec) => `isomiso6mp41${codec}`;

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
function validateDimensions(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 1 || height < 1 || width > 65535 || height > 65535) {
    throw new Error("This photo's dimensions cannot be stored in an MP4 video.");
  }
}

export function makeMp4(samples, { width, height, codedWidth = width, codedHeight = height, fps, codec, description }) {
  validateDimensions(width, height);
  validateDimensions(codedWidth, codedHeight);
  if (![0, 1].includes(codedWidth - width) || ![0, 1].includes(codedHeight - height)) {
    throw new Error("The encoded dimensions do not match the photo.");
  }
  const configBox = codecBoxes[codec];
  if (!configBox || !description?.byteLength || !samples[0]?.key ||
      samples.some(({ data }) => !data.byteLength || data.byteLength > 0xffffffff)) {
    throw new Error("The encoder did not provide a complete MP4 video stream.");
  }
  if (!Number.isInteger(fps) || fps < 1 || fps > 60) {
    throw new Error("Enter a frame rate from 1 to 60.");
  }
  const brand = atom("ftyp", text.encode("isom"), u32(0), text.encode(compatibleBrands(codec)));
  const count = samples.length;
  const mvhd = atom("mvhd", u32(0, 0, 0, fps, count, 65536), u16(256),
    zeros(10), matrix, zeros(24), u32(2));
  const tkhd = atom("tkhd", u32(7, 0, 0, 1, 0, count), zeros(16),
    matrix, u32(width * 65536, height * 65536));
  const mdhd = atom("mdhd", u32(0, 0, 0, fps, count), u16(0x55c4, 0));
  const handler = atom("hdlr", u32(0, 0), text.encode("vide"), zeros(13));
  const vmhd = atom("vmhd", u32(1), u16(0, 0, 0, 0));
  const dref = atom("dref", u32(0, 1), atom("url ", u32(1)));
  const aperture = codedWidth === width && codedHeight === height ? [] : [
    atom("clap", u32(width, 1, height, 1, width - codedWidth, 2, height - codedHeight, 2)),
  ];
  const entry = atom(codec, zeros(6), u16(1), zeros(16), u16(codedWidth, codedHeight),
    u32(72 * 65536, 72 * 65536, 0), u16(1), zeros(32), u16(24, 0xffff),
    atom(configBox, description), ...aperture);
  const keys = samples.flatMap(({ key }, index) => key ? [index + 1] : []);
  const frames = samples.map(({ data }) => data);
  const mdat = atom("mdat", ...frames);
  const headerSize = mdat.size - frames.reduce((sum, frame) => sum + frame.byteLength, 0);
  const movieHeader = (offset) => {
    const positions = frames.map((frame) => {
      const position = u64(offset);
      offset += frame.byteLength;
      return position;
    });
    const stbl = atom("stbl",
      atom("stsd", u32(0, 1), entry),
      atom("stts", u32(0, 1, count, 1)),
      atom("stss", u32(0, keys.length, ...keys)),
      atom("stsc", u32(0, 1, 1, 1, 1)),
      atom("stsz", u32(0, 0, count, ...frames.map((frame) => frame.byteLength))),
      atom("co64", u32(0, count), ...positions));
    const minf = atom("minf", vmhd, atom("dinf", dref), stbl);
    return atom("moov", mvhd, atom("trak", tkhd, atom("mdia", mdhd, handler, minf)));
  };
  const moovSize = movieHeader(0).size;
  return new Blob([brand, movieHeader(brand.size + moovSize + headerSize), mdat], { type: "video/mp4" });
}

// Read the fixed MP4 layout written by makeMp4, not arbitrary MP4 tracks.
export async function readVideoFsMovie(file) {
  const header = await file.slice(0, 40).arrayBuffer();
  const view = new DataView(header);
  const ascii = new TextDecoder();
  if (view.byteLength !== 40 || view.getUint32(0) !== 32 ||
      ascii.decode(header.slice(4, 12)) !== "ftypisom") return null;
  const codec = ascii.decode(header.slice(28, 32));
  if (!Object.hasOwn(codecBoxes, codec) ||
      ascii.decode(header.slice(16, 32)) !== compatibleBrands(codec)) return null;

  const invalid = () => new Error("The VideoFS MP4 has an invalid or incomplete frame table.");
  const size = view.getUint32(32);
  const mediaStart = 32 + size;
  if (ascii.decode(header.slice(36)) !== "moov" ||
      size < 8 || size > 65536 || mediaStart + 8 > file.size) throw invalid();
  const bytes = await file.slice(40, mediaStart).arrayBuffer();

  const box = (parent, type, skip = 0) => {
    for (let i = skip; i + 8 <= parent.byteLength;) {
      const length = parent.getUint32(i);
      if (length < 8 || i + length > parent.byteLength) break;
      const offset = parent.byteOffset + i;
      if (ascii.decode(new Uint8Array(bytes, offset + 4, 4)) === type) {
        return new DataView(bytes, offset + 8, length - 8);
      }
      i += length;
    }
    throw invalid();
  };
  const track = box(new DataView(bytes), "trak");
  const media = box(track, "mdia");
  const times = box(media, "mdhd");
  const table = box(box(media, "minf"), "stbl");
  const timing = box(table, "stts");
  const sizes = box(table, "stsz");
  const offsets = box(table, "co64");
  const sync = box(table, "stss");
  if (times.byteLength < 20 || timing.byteLength !== 16 || sizes.byteLength < 12 ||
      offsets.byteLength < 8 || sync.byteLength < 12) throw invalid();
  const fps = times.getUint32(12);
  const count = sizes.getUint32(8);
  const keyCount = sync.getUint32(4);
  if (fps < 1 || fps > 60 || !count || times.getUint32(16) !== count ||
      timing.getUint32(4) !== 1 || timing.getUint32(8) !== count || timing.getUint32(12) !== 1 ||
      sizes.getUint32(4) !== 0 || sizes.byteLength !== 12 + count * 4 ||
      offsets.getUint32(4) !== count || offsets.byteLength !== 8 + count * 8 ||
      keyCount > count || sync.byteLength !== 8 + keyCount * 4) throw invalid();
  const keys = Array.from({ length: keyCount }, (_, i) => sync.getUint32(8 + i * 4) - 1);
  if (keys[0] !== 0 || keys.some((key, i) => key >= count || (i > 0 && key <= keys[i - 1]))) throw invalid();
  let end = mediaStart + 8;
  const samples = Array.from({ length: count }, (_, i) => {
    const offset = Number(offsets.getBigUint64(8 + i * 8));
    if (!Number.isSafeInteger(offset) || offset < end) throw invalid();
    end = offset + sizes.getUint32(12 + i * 4);
    if (end === offset || end > file.size) throw invalid();
    return { offset, end };
  });
  if (codec !== "av01") return { fps, count };

  const entry = box(box(table, "stsd"), codec, 8);
  const config = box(entry, "av1C", 78);
  if (config.byteLength < 4 || config.getUint8(0) !== 0x81) throw invalid();
  const profile = config.getUint8(1) >>> 5;
  const level = String(config.getUint8(1) & 31).padStart(2, "0");
  const flags = config.getUint8(2);
  const tier = flags & 0x80 ? "H" : "M";
  const depth = flags & 0x20 ? "12" : flags & 0x40 ? "10" : "08";
  return {
    fps, count, samples, keys,
    decoderConfig: {
      codec: `av01.${profile}.${level}${tier}.${depth}`,
      codedWidth: entry.getUint16(24),
      codedHeight: entry.getUint16(26),
      hardwareAcceleration: "prefer-software",
      optimizeForLatency: true,
    },
  };
}

function av1Description(data) {
  let offset = 0;
  while (offset < data.length) {
    const start = offset;
    const header = data[offset++];
    if (header & 4) offset++;
    if (!(header & 2)) break;
    let size = 0;
    let complete = false;
    for (let i = 0; i < 8 && offset < data.length; i++) {
      const byte = data[offset++];
      size += (byte & 127) * 2 ** (7 * i);
      if (byte < 128) {
        complete = true;
        break;
      }
    }
    if (!complete || offset + size > data.length) break;
    if (((header >> 3) & 15) === 1) {
      let bit = offset * 8;
      const read = (count) => {
        if (bit + count > (offset + size) * 8) throw new Error("Incomplete AV1 sequence header.");
        let value = 0;
        while (count--) {
          value = value * 2 + ((data[bit >> 3] >> (7 - (bit & 7))) & 1);
          bit++;
        }
        return value;
      };
      const profile = read(3);
      read(1);
      const reduced = read(1);
      if (!reduced) {
        if (read(1)) {
          read(32);
          read(32);
          if (read(1)) {
            let leading = 0;
            while (leading < 32 && !read(1)) leading++;
            if (leading < 32) read(leading);
          }
          if (read(1)) {
            read(5);
            read(32);
            read(5);
            read(5);
          }
        }
        read(1);
        read(5);
        read(12);
      }
      const level = read(5);
      const tier = !reduced && level > 7 ? read(1) : 0;
      // The encoder configuration requests 8-bit, 4:2:0 Main profile.
      if (profile !== 0) throw new Error("Unexpected AV1 profile.");
      return new Uint8Array([0x81, level, (tier << 7) | 0x0c, 0, ...data.subarray(start, offset + size)]);
    }
    offset += size;
  }
  throw new Error("The encoder did not return an AV1 sequence header.");
}

function candidates(width, height, fps) {
  const pixels = width * height;
  const hd = pixels <= 1920 * 1088 && Math.max(width, height) <= 2048;
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const avcLevel = hd ? (fps <= 30 && blocks <= 8192 ? "28" : "2a")
    : blocks <= 36864 ? (blocks * fps <= 983040 ? "33" : "34") : "3c";
  const hevcLevel = hd ? 123 : pixels <= 8912896 ? 153 : 186;
  const av1Level = hd ? "09" : pixels <= 8912896 ? "13" : pixels <= 35651584 ? "17" : "19";
  const bitrate = Math.round(Math.min(100_000_000, Math.max(1_000_000, pixels * fps * 0.42)));
  const common = { width, height, framerate: fps, latencyMode: "realtime", bitrate };
  return [
    { type: "avc1", label: "H.264", config: { ...common, codec: `avc1.6400${avcLevel}`, avc: { format: "avc" } } },
    { type: "hvc1", label: "HEVC", config: { ...common, codec: `hvc1.1.6.L${hevcLevel}.B0`, hevc: { format: "hevc" } } },
    { type: "av01", label: "AV1", config: { ...common, codec: `av01.0.${av1Level}M.08` } },
  ];
}

async function encodeFrames(photos, config, type, width, height, openPhoto, signal, onFrame) {
  const padded = config.width !== width || config.height !== height;
  let description;
  let encoderError;
  const samples = [];
  const encoder = new VideoEncoder({
    error: (error) => { encoderError = error; },
    output(chunk, metadata) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const decoderConfig = metadata?.decoderConfig;
      if (decoderConfig?.description) description = decoderConfig.description;
      if ((decoderConfig?.codedWidth && decoderConfig.codedWidth !== config.width) ||
          (decoderConfig?.codedHeight && decoderConfig.codedHeight !== config.height)) {
        encoderError = new Error("The encoder changed the video dimensions.");
      }
      samples.push({ data, key: chunk.type === "key", timestamp: chunk.timestamp });
    },
  });
  const abort = () => { if (encoder.state !== "closed") encoder.close(); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    encoder.configure(config);
    for (const [index, { file, reorient }] of photos.entries()) {
      signal.throwIfAborted();
      if (encoderError) throw encoderError;
      const image = await openPhoto(file, signal);
      let bitmap;
      let canvas;
      const timestamp = Math.round(index * 1e6 / config.framerate);
      const duration = Math.round((index + 1) * 1e6 / config.framerate) - timestamp;
      try {
        if (reorient && config.width * config.height <= 16_777_216) {
          // Some browsers expose oriented dimensions on HTMLImageElement but
          // give VideoFrame the original pixels. Canvas applies the orientation.
          canvas = document.createElement("canvas");
          canvas.width = config.width;
          canvas.height = config.height;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Could not apply the photo's orientation.");
          context.drawImage(image, 0, 0);
        } else if (reorient || padded) {
          bitmap = await createImageBitmap(image, 0, 0, config.width, config.height);
        }
        signal.throwIfAborted();
        const frame = new VideoFrame(canvas ?? bitmap ?? image, { timestamp, duration, alpha: "discard" });
        try {
          if (frame.displayWidth !== config.width || frame.displayHeight !== config.height) {
            throw new Error("The decoded frame does not match the video dimensions.");
          }
          encoder.encode(frame, { keyFrame: index === 0 });
        } finally {
          frame.close();
        }
      } finally {
        bitmap?.close();
        if (canvas) canvas.width = canvas.height = 1;
        image.removeAttribute("src");
      }
      // Flush one input at a time so mobile encoders cannot drop or reorder queued photos.
      await encoder.flush();
      if (encoderError) throw encoderError;
      if (samples.length !== index + 1 || samples[index].timestamp !== timestamp) {
        throw new Error("The encoder did not produce exactly one video frame per photo.");
      }
      onFrame(index + 1);
    }
    if (type === "av01" && !description) description = av1Description(samples[0].data);
    return makeMp4(samples, { width, height, codedWidth: config.width, codedHeight: config.height,
      fps: config.framerate, codec: type, description });
  } finally {
    signal.removeEventListener("abort", abort);
    abort();
  }
}

export async function encodeMp4(photos, width, height, fps, openPhoto, signal, onFrame) {
  validateDimensions(width, height);
  const attempts = candidates(width, height, fps);
  if ((width % 2 || height % 2) && width < 65535 && height < 65535) {
    attempts.push(...candidates(width + width % 2, height + height % 2, fps).filter(({ type }) => type !== "av01"));
  }
  let failure;
  for (const { type, label, config } of attempts) {
    signal.throwIfAborted();
    try {
      if (!(await VideoEncoder.isConfigSupported(config)).supported) continue;
      signal.throwIfAborted();
      const blob = await encodeFrames(photos, config, type, width, height, openPhoto, signal, onFrame);
      return { blob, codec: type, label, codedWidth: config.width, codedHeight: config.height };
    } catch (error) {
      signal.throwIfAborted();
      failure = error;
      console.warn(`Could not encode ${width} × ${height} as ${label}.`, error);
    }
  }
  throw new Error(`This device could not encode ${width} × ${height} at ${fps} fps without resizing. Try lowering the frame rate or using another device.`, { cause: failure });
}
