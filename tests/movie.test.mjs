import assert from "node:assert/strict";
import { test } from "node:test";
import { makeMovie } from "../movie.js";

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

test("MOV stores one frame per input in order at the exact odd dimensions and frame rate", async () => {
  const samples = [Buffer.from([0x11, 0x22]), Buffer.from([0x33, 0x44, 0x55])];
  const movie = makeMovie(samples.map((sample) => new Blob([sample])), 4033, 3025, 24);
  const bytes = Buffer.from(await movie.arrayBuffer());
  const mdia = findAtom(bytes, "moov", "trak", "mdia");
  const header = findAtom(mdia, "mdhd");
  assert.equal(header.readUInt32BE(12), 24, "media timescale");
  assert.equal(header.readUInt32BE(16), 2, "duration in ticks");

  const table = findAtom(mdia, "minf", "stbl");
  const description = findAtom(findAtom(table, "stsd").subarray(8), "png ");
  assert.equal(description.readUInt16BE(24), 4033);
  assert.equal(description.readUInt16BE(26), 3025);
  const timing = findAtom(table, "stts");
  assert.equal(timing.readUInt32BE(8), samples.length);
  assert.equal(timing.readUInt32BE(12), 1, "one tick per frame");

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

test("MOV rejects a stream that cannot represent the input without changing it", () => {
  assert.throws(() => makeMovie([], 1, 1, 30), /at least one frame/);
  assert.throws(() => makeMovie([new Blob(["frame"])], 65536, 1, 30), /dimensions/);
  assert.throws(() => makeMovie([new Blob(["frame"])], 1, 1, 0), /frame rate/);
});
