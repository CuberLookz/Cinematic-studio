CINEMATIC STUDIO V3 — TIMELINE UPDATE

This update replaces the existing root index.html and src/main.js.

GitHub upload steps:
1. Open your Cinematic-studio repository.
2. Replace index.html in the repository root with this index.html.
3. Open src/ and replace main.js with this src/main.js.
4. Commit changes. Wait for GitHub Actions Pages deployment to finish.
5. Open the Pages site and refresh it.

Notes:
- This update improves the timeline ruler, zoom, fit-to-view, playhead seeking,
  clip reordering, and video clip edge trimming.
- Voice and music are still single audio assets starting at timeline zero;
  fully independent multi-clip audio tracks are not implemented in this update.
- Browser-side MP4 export still depends on FFmpeg.wasm loading and available
  device memory. Test with a short project first, especially on mobile.
