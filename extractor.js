export async function extractFramesFromVideo(videoFile, frameInterval = 1, signal = undefined) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const url = URL.createObjectURL(videoFile);
    const frames = [];
    let frameCount = 0;
    let currentFrame = 0;

    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.pause();
      video.removeAttribute('src');
    };

    const captureFrame = async () => {
      if (signal?.aborted) {
        cleanup();
        reject(signal.reason);
        return;
      }

      if (currentFrame % frameInterval === 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);
        
        return new Promise((resolveCanvas) => {
          canvas.toBlob((blob) => {
            if (blob) {
              const timestamp = currentFrame / video.mozFrameDelay || (currentFrame / 30);
              frames.push({
                blob,
                frameNumber: currentFrame,
                capturedFrameNumber: Math.floor(currentFrame / frameInterval) + 1,
                timestamp,
              });
            }
            resolveCanvas();
          }, 'image/png');
        });
      }
    };

    video.addEventListener('loadedmetadata', () => {
      frameCount = Math.ceil(video.duration * 30);
      video.currentTime = 0;
    }, { once: true });

    video.addEventListener('seeked', async () => {
      await captureFrame();
      
      currentFrame++;
      if (currentFrame * frameInterval < frameCount) {
        video.currentTime = (currentFrame * frameInterval) / 30;
      } else {
        cleanup();
        resolve(frames);
      }
    });

    video.addEventListener('error', () => {
      cleanup();
      reject(new Error(`Cannot load video: ${videoFile.name}`));
    });

    video.addEventListener('play', () => {
      video.pause();
      video.currentTime = 0;
    });

    video.src = url;
  });
}

export async function extractFramesUsingCanvas(videoFile, frameInterval = 1, signal = undefined) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const url = URL.createObjectURL(videoFile);
    const frames = [];
    let attemptedFrame = 0;

    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.pause();
      video.removeAttribute('src');
    };

    const captureNextFrame = async () => {
      if (signal?.aborted) {
        cleanup();
        reject(signal.reason);
        return;
      }

      try {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);

        return new Promise((canvasResolve) => {
          canvas.toBlob((blob) => {
            if (blob) {
              const captureNumber = Math.floor(attemptedFrame / frameInterval) + 1;
              frames.push({
                blob,
                frameNumber: attemptedFrame,
                capturedFrameNumber: captureNumber,
                timestamp: video.currentTime,
              });
            }
            canvasResolve();
          }, 'image/png');
        });
      } catch (error) {
        console.error('Error capturing frame:', error);
      }
    };

    video.addEventListener('loadedmetadata', async () => {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      for (let i = 0; i < Math.ceil(video.duration * 30); i += frameInterval) {
        attemptedFrame = i;
        video.currentTime = i / 30;
        await new Promise(resolve => {
          video.addEventListener('seeked', async () => {
            await captureNextFrame();
            resolve();
          }, { once: true });
        });
      }

      cleanup();
      resolve(frames);
    }, { once: true });

    video.addEventListener('error', () => {
      cleanup();
      reject(new Error(`Cannot load video file: ${videoFile.name}. Try converting it to MP4.`));
    });

    video.src = url;
  });
}

export async function extractFrames(videoFile, frameInterval = 1, signal = undefined) {
  if (!videoFile) {
    throw new Error('No video file provided');
  }

  try {
    return await extractFramesUsingCanvas(videoFile, frameInterval, signal);
  } catch (error) {
    console.error('Frame extraction failed:', error);
    throw error;
  }
}

export function createZipFile(frames, videoFileName) {
  if (!window.zip || !window.zip.ZipWriter || !window.zip.BlobWriter) {
    throw new Error('ZIP writer not available. Please include zip.js library.');
  }
  
  const zipWriter = new window.zip.ZipWriter(new window.zip.BlobWriter());
  return zipWriter;
}
