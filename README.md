# VideoFS

VideoFS is an installable static app that turns each photo into one frame of a silent video. Conversion and metadata extraction run in your browser; no photos or exports are uploaded.

## Publish on GitHub Pages

1. Put these files, including `.nojekyll` and the `vendor` directory, in one push to your publishing branch (for example, `main`).
2. In the repository, open **Settings → Pages → Build and deployment**. Choose **Deploy from a branch**, then select your branch and **/(root)**.
3. Open the published HTTPS URL. All paths are relative, so a project URL such as `https://USERNAME.github.io/VideoFS/` works.

There is no build, dependency install, or custom Actions workflow. GitHub still runs its built-in Pages deployment after pushes to the publishing branch. Standard GitHub-hosted runners on public repositories do not draw from the included Actions compute allowance; check your account and plan for private repositories. See [Pages publishing](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) and [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

## Use the app

- In iPhone or iPad Safari, tap **Share → Add to Home Screen**, and enable **Open as Web App** if offered. Open the installed app once online to cache its files. Offline installation requires HTTPS (or localhost for development).
- Add and reorder up to 60 photos. You get one MP4 per exact width and height in the photo's display orientation, with one frame per photo and no resizing. Frame rate (1–60 fps, default 30) controls playback speed, not frame count.
- MP4s use high-quality lossy compression. The app prefers H.264 for playback compatibility, then tries HEVC or AV1 if the browser cannot encode that size. If a codec needs even dimensions, the app pads the right or bottom by one pixel and marks the original display area in the MP4. Players that ignore the clean-aperture metadata may show the padded edge.
- Use a current browser with WebCodecs encoding, such as Safari on iOS or Chrome. Codec, resolution, and HEIC support depend on the browser and device. If an export reports an unsupported size, try a lower frame rate or a different device. Successfully encoded sizes can still be downloaded.
- Download each MP4 or use **Share video** if file sharing is available. The JSON lists each video's dimensions and frame count and maps each converted photo to its output filename, frame number, and timestamps. It also includes file details and available EXIF fields; GPS is opt-in. Your photo picker may convert files or remove metadata before the app gets them. Save your exports before closing the app.
- **Your export** shows the combined MP4 size, the JSON file size, and the combined size of the photos used in the exported videos. Use **Show sizes in** to switch between KB and MB.

For local development, serve the root folder over localhost with any static web server. After changing app assets, increment the cache version in `sw.js` before publishing so existing installs get the new app shell. Close all tabs/windows for the app to allow a waiting update to activate.

Run the container tests with `node --test` on Node.js 22 or later. Node.js is not needed for hosting or using the app.

The bundled [exifr 7.1.3](https://github.com/MikeKovarik/exifr) is MIT-licensed; see [the included license](./vendor/exifr-LICENSE.txt).
