import { encodeMp4 } from "./movie.js";

const byId = (id) => document.getElementById(id);
const editor = byId("editor");
const photoPicker = byId("photos");
const photoList = byId("photo-list");
const progress = byId("progress");
const status = byId("status");
const sizeStats = byId("size-stats");
const photos = [];
const maxPhotos = 60;
const canExport = typeof VideoEncoder === "function" && typeof VideoFrame === "function";
const photoTags = [
  "Make", "Model", "LensMake", "LensModel", "DateTimeOriginal", "CreateDate", "OffsetTimeOriginal",
  "Orientation", "ExposureTime", "FNumber", "ISO", "FocalLength", "FocalLengthIn35mmFormat",
  "ExposureCompensation", "ExposureProgram", "MeteringMode", "Flash", "WhiteBalance", "ColorSpace",
];
const gpsTags = [
  "GPSLatitude", "GPSLatitudeRef", "GPSLongitude", "GPSLongitudeRef", "GPSAltitude", "GPSAltitudeRef",
];

let activeExport;
let exportUrls = [];
let currentSizeUnit = "kb";

function message(text, error = false) {
  status.textContent = text;
  status.classList.toggle("error", error);
  status.hidden = !text;
}

function formatSize(bytes, unit = currentSizeUnit) {
  if (unit === "mb") {
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }
  return (bytes / 1024).toFixed(2) + " KB";
}

function updateSizeDisplay(videoBytes, metadataBytes, photoBytes) {
  byId("video-size").textContent = formatSize(videoBytes, currentSizeUnit);
  byId("metadata-size").textContent = formatSize(metadataBytes, currentSizeUnit);
  byId("photos-size").textContent = formatSize(photoBytes, currentSizeUnit);
  byId("total-size").textContent = formatSize(videoBytes + metadataBytes + photoBytes, currentSizeUnit);
}

function setupSizeUnitToggle(videoBytes, metadataBytes, photoBytes) {
  const toggleButtons = document.querySelectorAll(".size-unit-toggle");
  toggleButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      toggleButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentSizeUnit = btn.dataset.unit;
      updateSizeDisplay(videoBytes, metadataBytes, photoBytes);
    });
  });
}

function updateControls() {
  byId("photo-count").textContent = !photos.length ? "No photos selected"
    : `${photos.length} ${photos.length === 1 ? "photo" : "photos"}`;
  byId("clear").disabled = !photos.length;
  byId("convert").disabled = Boolean(activeExport) || !canExport || !photos.length;
  byId("settings").disabled = Boolean(activeExport);
  byId("output-settings").disabled = Boolean(activeExport);
  byId("cancel").hidden = !activeExport;
}

function renderPhotos() {
  photoList.replaceChildren(...photos.map((file, index) => {
    const item = document.createElement("li");
    const name = document.createElement("span");
    const controls = document.createElement("div");
    name.className = "photo-name";
    name.textContent = `${index + 1}. ${file.name}`;
    controls.className = "photo-controls";

    for (const [label, text, direction] of [
      ["Move up", "↑", -1], ["Move down", "↓", 1], ["Remove", "×", 0],
    ]) {
      const button = document.createElement("button");
      const target = index + direction;
      button.type = "button";
      button.className = "secondary";
      button.textContent = text;
      button.setAttribute("aria-label", `${label}: ${file.name}`);
      button.disabled = target < 0 || target >= photos.length;
      button.addEventListener("click", () => {
        if (direction) [photos[index], photos[target]] = [photos[target], photos[index]];
        else photos.splice(index, 1);
        renderPhotos();
        const nextItem = photoList.children[Math.min(target, photos.length - 1)];
        const nextButton = nextItem?.querySelector(`[aria-label="${CSS.escape(`${label}: ${file.name}`)}"]:enabled`)
          ?? nextItem?.querySelector("button:enabled");
        (nextButton ?? photoPicker).focus();
      });
      controls.append(button);
    }
    item.append(name, controls);
    return item;
  }));
  updateControls();
}

photoPicker.addEventListener("change", () => {
  const selected = Array.from(photoPicker.files);
  if (!selected.length) return;
  const available = maxPhotos - photos.length;
  photos.push(...selected.slice(0, available));
  photoPicker.value = "";
  if (canExport) {
    message(selected.length > available ? `Only ${maxPhotos} photos can be added.` : "", selected.length > available);
  }
  renderPhotos();
});

byId("clear").addEventListener("click", () => {
  photos.length = 0;
  renderPhotos();
  if (canExport) message("");
  photoPicker.focus();
});

async function fileMetadata(file, index, includeLocation) {
  const camera = {};
  let location;
  let metadataWarning;
  try {
    const tags = await window.exifr.parse(file, {
      gps: includeLocation,
      pick: includeLocation ? [...photoTags, ...gpsTags] : photoTags,
      reviveValues: false,
      silentErrors: false,
    });
    for (const tag of photoTags) {
      if (tags?.[tag] !== undefined) camera[tag] = tags[tag];
    }
    if (includeLocation && Number.isFinite(tags?.latitude) && Number.isFinite(tags?.longitude)) {
      location = { latitude: tags.latitude, longitude: tags.longitude };
      if (Number.isFinite(tags.GPSAltitude)) {
        location.altitudeMeters = tags.GPSAltitudeRef === 1 ? -tags.GPSAltitude : tags.GPSAltitude;
      }
    }
  } catch (error) {
    metadataWarning = "Could not read embedded EXIF from this file.";
    console.warn(metadataWarning, error);
  }
  return {
    position: index + 1,
    name: file.name,
    type: file.type || null,
    sizeBytes: file.size,
    lastModified: new Date(file.lastModified).toISOString(),
    exif: Object.keys(camera).length ? camera : null,
    ...(location && { location }),
    ...(metadataWarning && { metadataWarning }),
  };
}

function openPhoto(file, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const image = new Image();
    const url = URL.createObjectURL(file);
    const finish = (error) => {
      signal.removeEventListener("abort", abort);
      image.onload = image.onerror = null;
      URL.revokeObjectURL(url);
      if (error) {
        image.removeAttribute("src");
        reject(error);
      } else {
        resolve(image);
      }
    };
    const abort = () => finish(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    image.onload = () => finish();
    image.onerror = () => finish(new Error(`Cannot open "${file.name}". Try exporting it as a JPEG.`));
    image.src = url;
  });
}

function showExports(exports, images, includeLocation) {
  const urls = [];
  function objectUrl(blob) {
    const url = URL.createObjectURL(blob);
    urls.push(url);
    return url;
  }
  try {
    const cards = exports.map(({ file, video, sources }) => {
      const card = byId("video-card").content.cloneNode(true);
      const { width, height, frameCount, fps } = video;
      card.querySelector("h3").textContent = `${width} × ${height}`;
      card.querySelector(".video-info").textContent = `${frameCount} ${frameCount === 1 ? "frame" : "frames"} · ${fps} fps · ${video.codecLabel} MP4`;
      const download = card.querySelector("a");
      download.href = objectUrl(file);
      download.download = file.name;

      const player = card.querySelector("video");
      const playback = card.querySelector(".playback");
      const playbackError = card.querySelector(".playback-error");
      player.setAttribute("aria-label", `${width} by ${height} MP4 preview`);
      playback.addEventListener("toggle", () => {
        if (playback.open && !player.hasAttribute("src")) player.src = download.href;
        if (!playback.open && !player.paused) player.pause();
      });
      player.addEventListener("error", () => {
        console.warn("Could not play this MP4.", player.error);
        playbackError.hidden = false;
      });

      const share = card.querySelector(".share");
      const shareStatus = card.querySelector(".share-status");
      share.hidden = !navigator.canShare?.({ files: [file] });
      share.addEventListener("click", async () => {
        shareStatus.hidden = true;
        try {
          await navigator.share({ files: [file] });
        } catch (error) {
          if (error.name === "AbortError") return;
          console.error("Could not share the video.", error);
          shareStatus.textContent = "Sharing failed. Download the video instead.";
          shareStatus.hidden = false;
        }
      });

      const details = card.querySelector(".frames");
      const image = details.querySelector("img");
      const previous = details.querySelector(".previous");
      const next = details.querySelector(".next");
      const frameInfo = details.querySelector(".frame-info");
      const frameUrls = [];
      let current = 0;
      const showFrame = () => {
        frameUrls[current] ??= objectUrl(sources[current]);
        image.src = frameUrls[current];
        image.alt = sources[current].name;
        frameInfo.textContent = `Frame ${current + 1} of ${frameCount}`;
        previous.disabled = current === 0;
        next.disabled = current === frameCount - 1;
      };
      details.addEventListener("toggle", () => { if (details.open) showFrame(); });
      previous.addEventListener("click", () => { current--; showFrame(); });
      next.addEventListener("click", () => { current++; showFrame(); });
      return card;
    });
    const metadata = { version: 2, includeLocation, videos: exports.map(({ video }) => video), images };
    const json = new Blob([JSON.stringify(metadata, null, 2)], { type: "application/json" });
    byId("metadata-download").href = objectUrl(json);
    byId("videos").replaceChildren(...cards);
    
    // Calculate file sizes
    const videoBytes = exports.reduce((sum, exp) => sum + exp.file.size, 0);
    const metadataBytes = json.size;
    const photoBytes = images.reduce((sum, img) => sum + img.sizeBytes, 0);
    
    // Display size statistics
    updateSizeDisplay(videoBytes, metadataBytes, photoBytes);
    setupSizeUnitToggle(videoBytes, metadataBytes, photoBytes);
    sizeStats.hidden = false;
  } catch (error) {
    urls.forEach((url) => URL.revokeObjectURL(url));
    throw error;
  }
  exportUrls.forEach((url) => URL.revokeObjectURL(url));
  exportUrls = urls;
  byId("result").hidden = false;
}

editor.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (byId("convert").disabled) return;
  const files = photos.slice();
  const fps = byId("fps").valueAsNumber;
  const includeLocation = byId("location").checked;
  const controller = new AbortController();
  const { signal } = controller;
  activeExport = controller;
  updateControls();
  progress.value = 0;
  progress.hidden = false;
  try {
    const groups = new Map();
    for (const [index, file] of files.entries()) {
      signal.throwIfAborted();
      message(`Processing photo ${index + 1} of ${files.length}…`);
      const metadata = await fileMetadata(file, index, includeLocation);
      const image = await openPhoto(file, signal);
      const { naturalWidth: width, naturalHeight: height } = image;
      image.removeAttribute("src");
      const key = `${width}x${height}`;
      if (!groups.has(key)) groups.set(key, { width, height, sources: [], images: [] });
      const group = groups.get(key);
      const indexInVideo = group.sources.length;
      group.sources.push(file);
      group.images.push({
        ...metadata,
        width,
        height,
        videoName: `videofs-${key}.mp4`,
        frameNumber: indexInVideo + 1,
        startSeconds: indexInVideo / fps,
        endSeconds: (indexInVideo + 1) / fps,
      });
      progress.value = (index + 1) / (2 * files.length);
    }
    const exports = [];
    const images = [];
    const failures = [];
    let encoded = files.length;
    for (const { width, height, sources, images: entries } of groups.values()) {
      signal.throwIfAborted();
      message(`Encoding ${width} × ${height} MP4…`);
      const frameCount = sources.length;
      try {
        const inputs = sources.map((file, index) => {
          const orientation = entries[index].exif?.Orientation;
          return { file, reorient: Boolean(orientation && orientation !== 1 && orientation !== "Horizontal (normal)") };
        });
        const { blob, codec, label, codedWidth, codedHeight } = await encodeMp4(
          inputs, width, height, fps, openPhoto, signal,
          (count) => { progress.value = Math.max(progress.value, (encoded + count) / (2 * files.length)); },
        );
        const file = new File([blob], entries[0].videoName, { type: blob.type });
        exports.push({
          file, sources,
          video: {
            name: file.name, mimeType: file.type, codec, codecLabel: label, sizeBytes: file.size,
            width, height, codedWidth, codedHeight, fps, frameCount, durationSeconds: frameCount / fps,
          },
        });
        images.push(...entries);
      } catch (error) {
        signal.throwIfAborted();
        console.error(`Could not export ${width} × ${height}.`, error);
        failures.push(error.message);
      }
      encoded += frameCount;
      progress.value = encoded / (2 * files.length);
    }
    signal.throwIfAborted();
    if (!exports.length) throw new Error(failures.join(" "));
    images.sort((a, b) => a.position - b.position);
    showExports(exports, images, includeLocation);
    const warnings = images.filter((image) => image.metadataWarning).length;
    message(`${exports.length} ${exports.length === 1 ? "video" : "videos"} ready to download.` +
      (warnings ? ` Embedded EXIF could not be read for ${warnings} of ${images.length} photos; file details are still included.` : "") +
      (failures.length ? ` ${failures.join(" ")}` : ""), failures.length > 0);
  } catch (error) {
    const cancelled = error.name === "AbortError";
    if (!cancelled) console.error("Video export failed.", error);
    message(cancelled ? "Export cancelled." : error.message, !cancelled);
  } finally {
    activeExport = undefined;
    progress.hidden = true;
    updateControls();
  }
});

byId("cancel").addEventListener("click", () => activeExport?.abort());

if (!canExport) {
  message("MP4 export needs a browser with WebCodecs video encoding. Try the latest Safari or Chrome.", true);
}
updateControls();

if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).then((registration) => {
    if (registration.active) return;
    const worker = registration.installing ?? registration.waiting;
    const check = () => {
      if (worker?.state === "redundant") byId("offline-error").hidden = false;
    };
    worker?.addEventListener("statechange", check);
    check();
  }).catch((error) => {
    console.error("Offline setup failed.", error);
    byId("offline-error").hidden = false;
  });
}
