import { encodeMp4 } from "./movie.js";
import { extractFrames } from "./extractor.js";

const byId = (id) => document.getElementById(id);
const editor = byId("editor");
const photoPicker = byId("photos");
const photoList = byId("photo-list");
const progress = byId("progress");
const status = byId("status");
const sizeUnit = byId("size-unit");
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
let exportSizes = [];

function message(text, error = false) {
  status.textContent = text;
  status.classList.toggle("error", error);
  status.hidden = !text;
}

function updateSizeDisplay() {
  const unit = sizeUnit.value;
  const divisor = unit === "MB" ? 1_000_000 : 1_000;
  for (const [element, bytes] of exportSizes) {
    const value = bytes / divisor;
    element.textContent = value > 0 && value < 0.01 ? `<0.01 ${unit}` : `${value.toFixed(2)} ${unit}`;
  }
}

sizeUnit.addEventListener("change", updateSizeDisplay);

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
    const videoBytes = exports.reduce((sum, exp) => sum + exp.file.size, 0);
    const photoBytes = images.reduce((sum, img) => sum + img.sizeBytes, 0);
    exportSizes = [
      [byId("video-size"), videoBytes],
      [byId("metadata-size"), json.size],
      [byId("photos-size"), photoBytes],
    ];
    updateSizeDisplay();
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

// Mode switching
function initModeSwitch() {
  const photosToVideoBtn = byId("mode-photos-to-video");
  const videoToPhotosBtn = byId("mode-video-to-photos");
  const editorForm = byId("editor");
  const extractorForm = byId("video-extractor");
  const pageTitle = byId("page-title");
  const pageDescription = byId("page-description");

  if (!photosToVideoBtn || !videoToPhotosBtn) return;

  function switchMode(toVideoMode) {
    const isPhotosMode = toVideoMode;
    
    photosToVideoBtn.classList.toggle("active", isPhotosMode);
    videoToPhotosBtn.classList.toggle("active", !isPhotosMode);
    
    editorForm.hidden = !isPhotosMode;
    extractorForm.hidden = isPhotosMode;
    byId("result").hidden = true;
    byId("extraction-result").hidden = true;
    
    if (isPhotosMode) {
      pageTitle.textContent = "Photos to video";
      pageDescription.textContent = "Turn each photo into one full-resolution frame. Photos with the same dimensions go into one MP4. Nothing is uploaded.";
    } else {
      pageTitle.textContent = "Video to photos";
      pageDescription.textContent = "Upload a video file and extract individual frames as photos. Optionally load metadata to restore photo information.";
    }
  }

  photosToVideoBtn?.addEventListener("click", () => switchMode(true));
  videoToPhotosBtn?.addEventListener("click", () => switchMode(false));
}

// Video to Photos functionality
const videoFilePicker = byId("video-file");
const metadataFilePicker = byId("metadata-file");
const videoPreview = byId("video-preview");
const videoInfo = byId("video-info");
const videoDetails = videoInfo?.querySelector(".video-details");
const metadataInfo = byId("metadata-info");
const metadataStatus = byId("metadata-status");
const extractEveryFrame = byId("extract-every-frame");
const frameIntervalSettings = byId("frame-interval-settings");
const frameInterval = byId("frame-interval");
const extractBtn = byId("extract");
const extractCancelBtn = byId("extract-cancel");
const extractionForm = byId("video-extractor");
const extractionProgress = byId("extraction-progress");
const extractionMsg = byId("extraction-message");
const extractionStatus = byId("extraction-status");
const downloadAllBtn = byId("download-all-photos");
const extractionResult = byId("extraction-result");
const photosGrid = byId("photos-grid");
const photosExtractedCount = byId("photos-extracted-count");
const photosExtractedSize = byId("photos-extracted-size");

let selectedVideoFile = null;
let loadedMetadata = null;
let activeExtraction = null;
let extractedFrames = [];
let extractionUrls = [];

function extractionMessage(text, error = false) {
  if (extractionMsg) {
    extractionMsg.textContent = text;
    extractionMsg.classList.toggle("error", error);
    extractionMsg.hidden = !text;
  }
}

function updateExtractionControls() {
  if (extractBtn && extractCancelBtn && extractionStatus) {
    extractBtn.disabled = !selectedVideoFile || !!activeExtraction;
    extractCancelBtn.hidden = !activeExtraction;
    extractionStatus.textContent = selectedVideoFile 
      ? `${selectedVideoFile.name} selected`
      : "No video selected";
  }
}

videoFilePicker?.addEventListener("change", (e) => {
  selectedVideoFile = e.target.files?.[0] || null;
  
  if (selectedVideoFile && videoPreview && videoInfo) {
    const url = URL.createObjectURL(selectedVideoFile);
    videoPreview.src = url;
    
    videoPreview.addEventListener("loadedmetadata", () => {
      const duration = Math.round(videoPreview.duration * 100) / 100;
      const fps = Math.round(videoPreview.videoWidth) > 0 ? 30 : "unknown";
      if (videoDetails) {
        videoDetails.textContent = `${videoPreview.videoWidth} × ${videoPreview.videoHeight} · ${duration}s duration`;
      }
      videoInfo.hidden = false;
    }, { once: true });
    
    videoInfo.hidden = false;
  } else if (videoInfo) {
    videoInfo.hidden = true;
  }
  
  updateExtractionControls();
});

metadataFilePicker?.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  
  if (file && metadataStatus && metadataInfo) {
    try {
      const text = await file.text();
      loadedMetadata = JSON.parse(text);
      metadataStatus.textContent = `${loadedMetadata.images?.length || 0} images in metadata`;
      metadataInfo.hidden = false;
      extractionMessage("");
    } catch (error) {
      loadedMetadata = null;
      metadataStatus.textContent = "Error loading metadata";
      extractionMessage("Invalid metadata file", true);
    }
  } else if (metadataInfo) {
    loadedMetadata = null;
    metadataInfo.hidden = true;
  }
});

extractEveryFrame?.addEventListener("change", (e) => {
  if (frameIntervalSettings) {
    frameIntervalSettings.hidden = e.target.checked;
  }
});

extractionForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  
  if (!selectedVideoFile || (extractBtn && extractBtn.disabled)) return;
  
  const controller = new AbortController();
  activeExtraction = controller;
  updateExtractionControls();
  
  if (extractionProgress) {
    extractionProgress.value = 0;
    extractionProgress.hidden = false;
  }
  extractedFrames = [];
  
  try {
    const interval = extractEveryFrame.checked ? 1 : frameInterval.valueAsNumber;
    extractionMessage(`Extracting frames from ${selectedVideoFile.name}…`);
    
    extractedFrames = await extractFrames(selectedVideoFile, interval, controller.signal);
    
    if (extractedFrames.length === 0) {
      throw new Error("No frames could be extracted from the video");
    }
    
    displayExtractedPhotos();
    extractionMessage(`Successfully extracted ${extractedFrames.length} photos`);
  } catch (error) {
    const cancelled = error.name === "AbortError";
    if (!cancelled) console.error("Photo extraction failed:", error);
    extractionMessage(cancelled ? "Extraction cancelled" : error.message, !cancelled);
  } finally {
    activeExtraction = null;
    if (extractionProgress) {
      extractionProgress.hidden = true;
    }
    updateExtractionControls();
  }
});

extractCancelBtn?.addEventListener("click", () => {
  activeExtraction?.abort();
});

function extractedPhotoFilename(frame) {
  return `photo-${String(frame.capturedFrameNumber).padStart(4, "0")}.jpg`;
}

function displayExtractedPhotos() {
  extractionUrls.forEach(url => URL.revokeObjectURL(url));
  extractionUrls = [];
  
  const cards = extractedFrames.map((frame, index) => {
    const url = URL.createObjectURL(frame.blob);
    extractionUrls.push(url);
    
    const card = document.createElement("div");
    card.className = "photo-card";
    
    const img = document.createElement("img");
    img.src = url;
    img.alt = `Extracted frame ${index + 1}`;
    
    const info = document.createElement("div");
    info.className = "photo-card-info";
    info.textContent = `Frame ${frame.capturedFrameNumber}`;
    
    const actions = document.createElement("div");
    actions.className = "photo-card-actions";
    
    const downloadBtn = document.createElement("button");
    downloadBtn.type = "button";
    downloadBtn.className = "button";
    downloadBtn.textContent = "Download";
    downloadBtn.addEventListener("click", () => {
      const a = document.createElement("a");
      a.href = url;
      a.download = extractedPhotoFilename(frame);
      a.click();
    });
    
    actions.appendChild(downloadBtn);
    
    card.appendChild(img);
    card.appendChild(info);
    card.appendChild(actions);
    
    return card;
  });
  
  if (photosGrid && photosExtractedCount && photosExtractedSize) {
    photosGrid.replaceChildren(...cards);
    
    const totalSize = extractedFrames.reduce((sum, f) => sum + f.blob.size, 0);
    photosExtractedCount.textContent = extractedFrames.length;
    photosExtractedSize.textContent = `${(totalSize / 1024).toFixed(2)} KB`;
  }
  
  if (extractionResult) {
    extractionResult.hidden = false;
  }
}

downloadAllBtn?.addEventListener("click", async () => {
  if (extractedFrames.length === 0) return;
  
  try {
    if (downloadAllBtn) {
      downloadAllBtn.disabled = true;
    }
    extractionMessage("Preparing download…");
    
    const links = extractedFrames.map((frame, index) => ({
      url: extractionUrls[index],
      filename: extractedPhotoFilename(frame),
    }));
    
    for (const { url, filename } of links) {
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      
      await new Promise(r => setTimeout(r, 100));
    }
    
    extractionMessage("All photos downloaded");
  } catch (error) {
    console.error("Download failed:", error);
    extractionMessage(error.message, true);
  } finally {
    if (downloadAllBtn) {
      downloadAllBtn.disabled = false;
    }
  }
});

try {
  initModeSwitch();
  console.log("initModeSwitch called successfully");
} catch (error) {
  console.error("Error calling initModeSwitch:", error);
}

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

