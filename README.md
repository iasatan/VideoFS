# VideoFS

VideoFS is an installable static app that turns each photo into one frame of a silent video. Conversion and metadata extraction run in your browser; no photos or exports are uploaded.

## Publish on GitHub Pages

1. Put these files, including `.nojekyll` and the `vendor` directory, in one push to your publishing branch (for example, `main`).
2. In the repository, open **Settings → Pages → Build and deployment**. Choose **Deploy from a branch**, then select your branch and **/(root)**.
3. Open the published HTTPS URL. All paths are relative, so a project URL such as `https://USERNAME.github.io/VideoFS/` works.

There is no build, dependency install, or custom Actions workflow. GitHub still runs its built-in Pages deployment after pushes to the publishing branch. Standard GitHub-hosted runners on public repositories do not draw from the included Actions compute allowance; check your account and plan for private repositories. See [Pages publishing](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) and [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

## Use the app

- In iPhone or iPad Safari, tap **Share → Add to Home Screen**, and enable **Open as Web App** if offered. Open the installed app once online to cache its files. Offline installation requires HTTPS (or localhost for development).
- Add and reorder up to 60 photos. You get one video per exact width and height in the photo's display orientation, with no resizing or cropping. Each photo is exactly one frame. Frame rate (1–60 fps, default 30) controls playback speed, not the frame count.
- MOV files contain lossless PNG frames of the browser's decoded 8-bit sRGB pixels, not the original photo bytes. No lossy video compression is applied, but HDR and wide-gamut colors are converted to sRGB. MOVs can be large, and this codec isn't supported by every browser or by all iOS players. Use **Preview frames** in the app or a compatible player such as VLC to open the saved file.
- Use Safari 16.4 or later on iOS. Photo decoding is browser-dependent, including HEIC. If the browser cannot open a photo, remove it or open a browser-compatible copy.
- Download each MOV or use **Share video** if file sharing is available. The JSON lists each video's dimensions and frame count and maps every input photo to its output filename, frame number, and timestamps. It also includes file details and available EXIF fields; GPS is opt-in. Your photo picker may convert files or remove metadata before the app gets them. Save your exports before closing the app.

For local development, serve the root folder over localhost with any static web server. After changing app assets, increment the cache version in `sw.js` before publishing so existing installs get the new app shell. Close all tabs/windows for the app to allow a waiting update to activate.

Run the container tests with `node --test` on Node.js 22 or later. Node.js is not needed for hosting or using the app.

The bundled [exifr 7.1.3](https://github.com/MikeKovarik/exifr) is MIT-licensed; see [the included license](./vendor/exifr-LICENSE.txt).
