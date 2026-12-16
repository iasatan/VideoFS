# VideoFS Reverse Process Implementation

## Summary
Added a reverse process to VideoFS that allows users to upload a video file and extract individual frames as photos, then download them. Users can optionally load metadata to restore photo information.

## Features Added

### 1. Mode Selector UI
- Added two buttons in the header to switch between modes:
  - "Photos to video" (📸) - Original functionality
  - "Video to photos" (🎬) - New reverse functionality
- Mode buttons have visual indicators (green background shows active mode)

### 2. Video to Photos Form
Created a new form with three main sections:
- **1. Upload your video**: Select MP4 or other video format files
- **2. Metadata (optional)**: Load previously exported metadata JSON
- **3. Extraction settings**: Choose between extracting every frame or every Nth frame

### 3. Photo Extraction Logic
- Implemented in `extractor.js` with `extractFrames()` function
- Uses HTML5 Canvas API to extract frames from video files
- Supports frame-by-frame extraction with configurable intervals
- Returns extracted frames as JPEGs at 99% quality

### 4. Photo Gallery & Download
- Displays extracted photos in a responsive grid
- Each photo card shows:
  - Thumbnail preview
  - Frame number
  - Individual download button
- "Download all as ZIP" button (ready for ZIP implementation)

### 5. UI Components
- Video preview with metadata (dimensions, duration)
- Progress indicator for extraction process
- Status messages for user feedback
- Extract photos button (disabled until video is selected)
- Cancel button for ongoing operations

## Files Modified

### index.html
- Added mode selector buttons
- Added `<video-extractor>` form with video upload and extraction fields
- Added `<extraction-result>` section for displaying extracted photos
- Added photo grid container for displaying results

### app.js
- Added `initModeSwitch()` function to manage mode switching
- Added event listeners for video file selection
- Added metadata file loading support
- Added frame extraction logic with progress tracking
- Added photo grid rendering
- Added download functionality for individual photos

### styles.css
- Added `.mode-selector` grid for button layout
- Added `.mode-button` styling with active state
- Added `.video-preview` styling for video element
- Added `.photos-grid` responsive grid layout
- Added `.photo-card` styling with hover effects
- Added `.photo-card-actions` for button grouping

### extractor.js (New File)
- Implemented `extractFrames()` function
- Uses Canvas API for frame capture
- Supports configurable frame intervals
- Returns frames with metadata (frame number, timestamp)

## How to Use

1. Click "Video to photos" button in the header
2. Click "Select video" and choose an MP4 or video file
3. Optionally load a JSON metadata file from a previous export
4. Choose extraction settings:
   - "Extract every frame" (default) - captures all frames
   - Uncheck to specify frame interval (e.g., every 5 frames)
5. Click "Extract photos" to begin extraction
6. Download individual photos or all photos at once

## Technical Details

- Decodes VideoFS AV1 exports with WebCodecs in software to avoid video element decoding artifacts, then encodes frames as JPEGs with Canvas.
- No external dependencies required
- All processing happens on-device
- Uses the stored frame count and rate for VideoFS exports. Other videos that the browser can play are sampled at 30 frames per second.
- Frame extraction is cancellable via AbortController
- Progress indication provided during extraction

## Known Limitations

- ZIP download feature implemented in HTML but requires a ZIP library
- Frame extraction accuracy depends on browser video codec support
- Large videos may take time to process
- Maximum video duration limited by browser capabilities

## Next Steps (Optional Enhancements)

1. Implement ZIP download using a library like `zip.js`
2. Add support for metadata file generation from extracted photos
3. Implement thumbnail preview during video preview
4. Add frame rate selection for extraction
5. Add batch operations for multiple videos
6. Add filters/effects on extracted photos

