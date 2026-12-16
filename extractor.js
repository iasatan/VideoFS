import { readVideoFsMovie } from "./movie.js";

function frameCapture() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Could not open a canvas for photo extraction.");
  return async (source, width, height, frameNumber, fps, interval) => {
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    context.drawImage(source, 0, 0, width, height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.99));
    if (blob?.type !== "image/jpeg") throw new Error(`Could not create a JPEG for frame ${frameNumber + 1}.`);
    return {
      blob,
      frameNumber,
      capturedFrameNumber: frameNumber / interval + 1,
      timestamp: frameNumber / fps,
    };
  };
}

async function extractAv1(file, movie, interval, signal) {
  const { decoderConfig, fps, keys, samples, count } = movie;
  if (typeof VideoDecoder === "undefined" || !(await VideoDecoder.isConfigSupported(decoderConfig)).supported) {
    throw new Error("This browser cannot decode this VideoFS AV1 video in software. Try an up-to-date version of Chrome.");
  }
  signal?.throwIfAborted();
  const capture = frameCapture();
  const frames = [];
  let pending = [];
  let failure;
  const decoder = new VideoDecoder({
    error(error) { failure ??= error; },
    output(frame) {
      try {
        const index = Math.round(frame.timestamp * fps / 1e6);
        if (index % interval === 0 && !signal?.aborted) {
          pending.push(capture(frame, frame.displayWidth, frame.displayHeight, index, fps, interval)
            .then((photo) => frames.push(photo)).catch((error) => { failure ??= error; }));
        }
      } finally {
        frame.close();
      }
    },
  });
  const close = () => { if (decoder.state !== "closed") decoder.close(); };
  signal?.addEventListener("abort", close, { once: true });
  try {
    decoder.configure(decoderConfig);
    for (const [group, start] of keys.entries()) {
      // Start at a key frame and decode any dependencies of the last requested photo.
      const last = Math.floor(((keys[group + 1] ?? count) - 1) / interval) * interval;
      if (last < start) continue;
      for (let index = start; index <= last; index++) {
        const { offset, end } = samples[index];
        const data = await file.slice(offset, end).arrayBuffer();
        signal?.throwIfAborted();
        if (failure) throw failure;
        decoder.decode(new EncodedVideoChunk({
          type: index === start ? "key" : "delta",
          timestamp: Math.round(index * 1e6 / fps),
          data,
        }));
      }
      await decoder.flush();
      await Promise.all(pending);
      pending = [];
      signal?.throwIfAborted();
      if (failure) throw failure;
    }
    frames.sort((a, b) => a.frameNumber - b.frameNumber);
    if (frames.length !== Math.ceil(count / interval) ||
        frames.some(({ frameNumber }, index) => frameNumber !== index * interval)) {
      throw new Error("The video decoder did not return every requested photo.");
    }
    return frames;
  } catch (error) {
    signal?.throwIfAborted();
    throw failure ?? error;
  } finally {
    signal?.removeEventListener("abort", close);
    close();
  }
}

function waitForVideo(video, event, signal, start) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener(event, ready);
      video.removeEventListener("error", failed);
      signal?.removeEventListener("abort", aborted);
    };
    const ready = () => { cleanup(); resolve(); };
    const failed = () => {
      cleanup();
      reject(new Error("Cannot read the video. Check that the file is intact and its format is supported by this browser."));
    };
    const aborted = () => { cleanup(); reject(signal.reason); };
    if (video.error) return failed();
    video.addEventListener(event, ready, { once: true });
    video.addEventListener("error", failed, { once: true });
    signal?.addEventListener("abort", aborted, { once: true });
    start();
  });
}

async function extractBySeeking(file, movie, interval, signal) {
  const video = document.createElement("video");
  const capture = frameCapture();
  const url = URL.createObjectURL(file);
  try {
    await waitForVideo(video, "loadeddata", signal, () => { video.src = url; });
    if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth || !video.videoHeight) {
      throw new Error("The file does not have a video track with a finite duration.");
    }
    const fps = movie?.fps ?? 30;
    const count = movie?.count ?? Math.ceil(video.duration * fps);
    const frames = [];
    for (let index = 0; index < count; index += interval) {
      signal?.throwIfAborted();
      // Avoid decoding on a frame boundary or seeking to the end of the video.
      const time = (index / fps + Math.min((index + 1) / fps, video.duration)) / 2;
      if (time !== video.currentTime) {
        await waitForVideo(video, "seeked", signal, () => { video.currentTime = time; });
      }
      frames.push(await capture(video, video.videoWidth, video.videoHeight, index, fps, interval));
    }
    signal?.throwIfAborted();
    return frames;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function extractFrames(file, interval = 1, signal) {
  if (!file) throw new Error("No video file provided.");
  if (!Number.isSafeInteger(interval) || interval < 1) throw new Error("Enter a positive whole frame interval.");
  signal?.throwIfAborted();
  const movie = await readVideoFsMovie(file);
  signal?.throwIfAborted();
  return movie?.decoderConfig
    ? extractAv1(file, movie, interval, signal)
    : extractBySeeking(file, movie, interval, signal);
}
