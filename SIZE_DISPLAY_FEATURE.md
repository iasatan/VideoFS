# Size Display Feature

## Overview
Added a new feature to VideoFS that displays detailed file size information after video export. Users can view the size of:
- Generated video file(s)
- Metadata JSON file
- Combined size of source photos
- Total size of all files

Users can toggle between **KB** and **MB** display units.

## Implementation Details

### Files Modified

#### 1. `index.html`
Added a new `size-stats` section to the result area with:
- Toggle buttons to switch between KB and MB display units
- Four size display items:
  - Video size
  - Metadata size
  - Combined photos size
  - Total size (highlighted)

```html
<div id="size-stats" hidden>
  <div class="size-toggle">
    <span>Size display:</span>
    <button type="button" class="size-unit-toggle secondary" data-unit="mb">MB</button>
    <button type="button" class="size-unit-toggle secondary active" data-unit="kb">KB</button>
  </div>
  <div class="size-breakdown">
    <!-- Individual size items -->
  </div>
</div>
```

#### 2. `styles.css`
Added comprehensive styling for the size display section:
- `.size-stats`: Container styling
- `.size-toggle`: Button toggle layout
- `.size-unit-toggle`: Individual toggle button styling with active state
- `.size-breakdown`: Grid layout for size items
- `.size-item`: Individual item styling with colored left border
- `.size-item.total`: Special styling for total row
- `.size-label` and `.size-value`: Label and value styling

The design follows the existing VideoFS style guide with:
- Responsive grid layout (auto-fits based on screen size)
- Accent color for important values
- Clear visual hierarchy between individual items and total

#### 3. `app.js`
Added three new functions and size-related initialization:

**New Variables:**
- `sizeStats`: Reference to the size-stats DOM element
- `currentSizeUnit`: Tracks current display unit ('kb' or 'mb'), defaults to 'kb'

**New Functions:**

1. **`formatSize(bytes, unit = currentSizeUnit)`**
   - Converts bytes to either KB or MB format
   - Returns formatted string (e.g., "5.23 MB")
   - Uses fixed 2 decimal places for consistency

2. **`updateSizeDisplay(videoBytes, metadataBytes, photoBytes)`**
   - Updates all size display elements with current unit
   - Called when unit is toggled
   - Recalculates and displays all four values

3. **`setupSizeUnitToggle(videoBytes, metadataBytes, photoBytes)`**
   - Initializes toggle button event listeners
   - Removes previous listeners to prevent duplicates
   - Updates display when toggle button is clicked
   - Manages active button state styling

**Modified Function:**
- `showExports()`: Now calculates and displays file sizes:
  - Calculates video bytes from exported files
  - Calculates metadata bytes from JSON blob
  - Calculates photo bytes from image metadata
  - Calls `updateSizeDisplay()` and `setupSizeUnitToggle()`
  - Shows the size-stats section

## User Experience

### How It Works
1. User selects photos and creates videos (existing functionality)
2. After export completes, the "Your export" section appears with:
   - Size statistics at the top
   - Video cards below
   - Download buttons at the bottom
3. User can click MB or KB buttons to toggle the display unit
4. All sizes update in real-time

### Display Format
- **KB Format**: Values shown in kilobytes (e.g., "5234.56 KB")
- **MB Format**: Values shown in megabytes (e.g., "5.11 MB")
- Both formats use 2 decimal places for precision
- Total row is visually distinct with full-width layout

### Responsive Design
- Grid layout adapts to screen width
- Minimum 12rem width per item
- On small screens, items stack vertically
- Total row spans full width for emphasis

## Testing

The size formatting logic has been tested with:
- Small file sizes (512 bytes = 0.50 KB)
- Typical sizes (1024 bytes = 1.00 KB)
- Large sizes (5 MB = 5.00 MB)
- Conversion accuracy between KB and MB

Example test results:
- 1024 bytes → "1.00 KB" ✓
- 1024 × 1024 bytes → "1.00 MB" ✓
- 5000000 bytes → "4882.81 KB" or "4.77 MB" ✓

## Browser Compatibility
- Works with all modern browsers supporting ES6+
- Responsive design compatible with mobile devices
- Accessible with keyboard navigation
- Semantic HTML structure for screen readers

## Files Changed Summary
- `index.html`: Added size statistics UI section
- `styles.css`: Added 7 new CSS rules for size display styling
- `app.js`: Added 3 new functions and size calculation logic

## Notes
- The size display appears only after successful video export
- Sizes are calculated from actual file/blob objects
- The feature is fully contained and doesn't affect existing functionality
- No external dependencies added
