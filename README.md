# Live Video Dubber (Chrome Extension)

A Manifest V3 Chrome extension that captures audio from any playing video tab, translates it in real time using the **Gemini Live API** (native audio-to-audio over WebSocket), replaces the tab's audio with dubbed speech, and renders live translated subtitles over the video (including fullscreen).

## Features

- **Real-time audio dubbing**: Captures tab audio via `chrome.tabCapture`, mutes (or ducks) the original audio, and plays translated speech live in 20 languages and 6 Gemini voices.
- **Live translated subtitles**: Shadow DOM subtitle overlay automatically positioned over the active `<video>` element, with fullscreen support and an optional original-speech line.
- **Live audio mixer**: Adjust Original Audio (`0%` = fully replaced, up to `100%` for voice-over ducking) and Dubbed Voice (`0%–150%`) on the fly without restarting.
- **Resilient MV3 architecture**: Offscreen document audio engine (`AudioWorklet` 16 kHz PCM capture + 24 kHz gapless PCM playback) with state-locked service worker lifecycle and automatic cleanup on tab close.

## Installation (Load Unpacked)

1. Open Chrome and navigate to `chrome://extensions/`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder (`live-video-dubber`).
4. Pin **Live Video Dubber** to your Chrome toolbar.

## Usage

1. Click the **Live Video Dubber** icon in your toolbar.
2. Expand **Gemini API & Model Settings** and paste your Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).
3. Open a tab with a playing video (e.g., YouTube, Vimeo, Twitch, or any HTML5 video).
4. Pick your **Target Language** and **Dubbed Voice**, then click **Start Live Dubbing**.
5. Use the **Original Audio** slider if you want to hear subtle background music/SFX underneath the dubbed voice, or leave it at `0% (Muted)` to fully replace the original audio.

## Project Structure

- `manifest.json` — Manifest V3 configuration and permissions
- `popup/` — Toolbar popup UI (`popup.html`, `popup.css`, `popup.js`)
- `background/service-worker.js` — State machine, offscreen document lifecycle, badge updates, and subtitle relay
- `offscreen/` — Persistent Web Audio engine (`offscreen.html`, `offscreen.js`, `pcm-processor.js`) and Gemini Live WebSocket client
- `content/subtitles.js` — Shadow DOM subtitle overlay with video tracking and fullscreen support
- `shared/constants.js` — Shared message types, languages, voices, and default settings
- `icons/` — 16×16, 48×48, and 128×128 PNG extension icons
