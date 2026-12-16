import assert from "node:assert/strict";
import { test } from "node:test";
import { makeMp4, readVideoFsMovie } from "../movie.js";

function findAtom(parent, ...path) {
  for (const type of path) {
    let child;
    for (let offset = 0; offset + 8 <= parent.length;) {
      const size = parent.readUInt32BE(offset);
      assert.ok(size >= 8 && offset + size <= parent.length, "invalid atom size");
      if (parent.toString("ascii", offset + 4, offset + 8) === type) {
        child = parent.subarray(offset + 8, offset + size);
        break;
      }
      offset += size;
    }
    assert.ok(child, `missing ${type}`);
    parent = child;
  }
  return parent;
}

test("MP4 stores one frame per input in order, including codec configuration and seek points", async () => {
  const samples = [Buffer.from([0x11, 0x22]), Buffer.from([0x33, 0x44, 0x55])];
  const config = Buffer.from([1, 100, 0, 40]);
  const movie = makeMp4(samples.map((data, i) => ({ data, key: i === 0 })), {
    width: 1920, height: 1080, fps: 24, codec: "avc1", description: config,
  });
  assert.equal(movie.type, "video/mp4");
  const bytes = Buffer.from(await movie.arrayBuffer());
  assert.equal(findAtom(bytes, "ftyp").toString("ascii", 0, 4), "isom");
  const mdia = findAtom(bytes, "moov", "trak", "mdia");
  const header = findAtom(mdia, "mdhd");
  assert.equal(header.readUInt32BE(12), 24, "media timescale");
  assert.equal(header.readUInt32BE(16), 2, "duration in ticks");

  const table = findAtom(mdia, "minf", "stbl");
  const description = findAtom(findAtom(table, "stsd").subarray(8), "avc1");
  assert.equal(description.readUInt16BE(24), 1920);
  assert.equal(description.readUInt16BE(26), 1080);
  assert.deepEqual(findAtom(description.subarray(78), "avcC"), config);
  const timing = findAtom(table, "stts");
  assert.equal(timing.readUInt32BE(8), samples.length);
  assert.equal(timing.readUInt32BE(12), 1, "one tick per frame");
  const sync = findAtom(table, "stss");
  assert.equal(sync.readUInt32BE(4), 1, "only one key frame");
  assert.equal(sync.readUInt32BE(8), 1, "first frame is the key frame");

  const sizes = findAtom(table, "stsz");
  const offsets = findAtom(table, "co64");
  assert.equal(sizes.readUInt32BE(8), samples.length);
  assert.equal(offsets.readUInt32BE(4), samples.length);
  samples.forEach((sample, i) => {
    const size = sizes.readUInt32BE(12 + i * 4);
    const offset = Number(offsets.readBigUInt64BE(8 + i * 8));
    assert.deepEqual(bytes.subarray(offset, offset + size), sample);
  });
});

test("MP4 signals the original display aperture for odd dimensions padded by the codec", async () => {
  const movie = makeMp4([{ data: Buffer.from([1]), key: true }], {
    width: 321, height: 240, codedWidth: 322, fps: 30, codec: "avc1", description: Buffer.from([1]),
  });
  const bytes = Buffer.from(await movie.arrayBuffer());
  const track = findAtom(bytes, "moov", "trak");
  const header = findAtom(track, "tkhd");
  assert.equal(header.readUInt32BE(76), 321 * 65536);
  assert.equal(header.readUInt32BE(80), 240 * 65536);
  const entry = findAtom(findAtom(track, "mdia", "minf", "stbl", "stsd").subarray(8), "avc1");
  assert.equal(entry.readUInt16BE(24), 322);
  const aperture = findAtom(entry.subarray(78), "clap");
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => aperture.readInt32BE(i * 4)), [
    321, 1, 240, 1, -1, 2, 0, 2,
  ]);
});

test("MP4 rejects a stream that cannot be played or would resize the image", () => {
  const samples = [{ data: Buffer.from([1]), key: true }];
  const config = { width: 321, height: 240, fps: 30, codec: "avc1", description: Buffer.from([1]) };
  assert.throws(() => makeMp4([], config), /complete/);
  assert.throws(() => makeMp4(samples, { ...config, description: undefined }), /complete/);
  assert.throws(() => makeMp4(samples, { ...config, codedWidth: 320 }), /dimensions/);
});

test("reads exact timing, key frames and sample positions from a VideoFS AV1 export", async () => {
  const data = [Uint8Array.of(10, 20), Uint8Array.of(30), Uint8Array.of(40, 50, 60)];
  const movie = makeMp4(data.map((bytes, i) => ({ data: bytes, key: i !== 1 })), {
    width: 321, height: 241, fps: 24, codec: "av01", description: Uint8Array.of(0x81, 0x10, 0x0c, 0),
  });
  const parsed = await readVideoFsMovie(movie);
  assert.equal(parsed.fps, 24);
  assert.equal(parsed.count, 3);
  assert.deepEqual(parsed.keys, [0, 2]);
  assert.equal(parsed.decoderConfig.codec, "av01.0.16M.08");
  assert.equal(parsed.decoderConfig.codedWidth, 321);
  for (const [i, { offset, end }] of parsed.samples.entries()) {
    assert.deepEqual(new Uint8Array(await movie.slice(offset, end).arrayBuffer()), data[i]);
  }
  await assert.rejects(readVideoFsMovie(movie.slice(0, -1)), /incomplete frame table/);
  assert.equal(await readVideoFsMovie(new Blob(["not a VideoFS export"])), null);
});
