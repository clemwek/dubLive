(() => {
  if (window.__liveVideoDubberInstalled) return;
  window.__liveVideoDubberInstalled = true;

  const HOST_ID = 'live-video-dubber-subtitle-host';
  const FADE_DELAY_MS = 5000;

  let enabled = true;
  let dubActive = false;
  let showOriginal = false;
  let subtitleSize = 'medium';
  let subtitleOpacity = 84;
  let currentLanguage = '';
  let fadeTimer = null;
  let pendingRender = false;
  let latestPayload = { translated: '', original: '' };
  let syncBannerText = '';

  let hostEl = null;
  let containerEl = null;
  let boxEl = null;
  let badgeEl = null;
  let originalEl = null;
  let translatedEl = null;
  let syncBannerEl = null;
  let miniBarEl = null;
  let miniLangEl = null;
  let miniCcBtn = null;

  function ensureOverlay() {
    if (hostEl && hostEl.isConnected && containerEl) return;

    const existing = document.getElementById(HOST_ID);
    if (existing) {
      existing.remove();
    }

    hostEl = document.createElement('div');
    hostEl.id = HOST_ID;
    hostEl.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden;';

    const shadow = hostEl.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 2147483647;
      }
      .lvd-wrap {
        position: fixed;
        left: 50%;
        bottom: 48px;
        transform: translateX(-50%);
        max-width: min(820px, 88vw);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
        opacity: 0;
        transition: opacity 180ms ease;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        text-align: center;
        pointer-events: none;
      }
      .lvd-wrap.visible {
        opacity: 1;
      }
      .lvd-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 2px 8px;
        border-radius: 999px;
        background: rgba(16, 185, 129, 0.9);
        color: #ffffff;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
      }
      .lvd-box {
        background: rgba(10, 12, 16, 0.84);
        backdrop-filter: blur(6px);
        -webkit-backdrop-filter: blur(6px);
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 10px;
        padding: 10px 18px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      }
      .lvd-original {
        color: rgba(226, 232, 240, 0.78);
        font-size: 14px;
        line-height: 1.35;
        margin-bottom: 4px;
        display: none;
      }
      .lvd-translated {
        color: #ffffff;
        font-size: clamp(16px, 2.1vw, 24px);
        font-weight: 600;
        line-height: 1.38;
        text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
        word-wrap: break-word;
      }
      .lvd-sync-banner {
        position: fixed;
        left: 50%;
        top: 50%;
        transform: translate(-50%, -50%);
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 10px 16px;
        border-radius: 999px;
        background: rgba(10, 12, 16, 0.86);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        border: 1px solid rgba(255, 255, 255, 0.18);
        color: #ffffff;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        font-size: 13px;
        font-weight: 600;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
        opacity: 0;
        transition: opacity 180ms ease;
        pointer-events: none;
      }
      .lvd-sync-banner.visible {
        opacity: 1;
      }
      .lvd-spinner {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        border: 2px solid rgba(255, 255, 255, 0.25);
        border-top-color: #10b981;
        animation: lvd-spin 0.8s linear infinite;
      }
      @keyframes lvd-spin {
        to { transform: rotate(360deg); }
      }
      .lvd-mini {
        position: fixed;
        top: 16px;
        right: 16px;
        display: none;
        align-items: center;
        gap: 6px;
        padding: 5px 8px 5px 10px;
        border-radius: 999px;
        background: rgba(10, 12, 16, 0.78);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        border: 1px solid rgba(255, 255, 255, 0.16);
        color: #f8fafc;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        font-size: 11.5px;
        font-weight: 600;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
        pointer-events: auto;
        opacity: 0.32;
        transition: opacity 160ms ease;
      }
      .lvd-mini.active {
        display: inline-flex;
      }
      .lvd-mini:hover {
        opacity: 1;
      }
      .lvd-mini-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #10b981;
      }
      .lvd-mini-btn {
        border: 1px solid rgba(255, 255, 255, 0.18);
        background: rgba(255, 255, 255, 0.1);
        color: #ffffff;
        border-radius: 999px;
        padding: 2px 7px;
        font-size: 10.5px;
        font-weight: 600;
        cursor: pointer;
        font-family: inherit;
      }
      .lvd-mini-btn:hover {
        background: rgba(255, 255, 255, 0.22);
      }
      .lvd-mini-btn.off {
        opacity: 0.45;
      }
      .lvd-mini-btn.stop {
        background: rgba(220, 38, 38, 0.85);
        border-color: rgba(248, 113, 113, 0.4);
      }
      .lvd-mini-btn.stop:hover {
        background: rgba(220, 38, 38, 1);
      }
    `;

    containerEl = document.createElement('div');
    containerEl.className = 'lvd-wrap';
    containerEl.setAttribute('part', 'wrapper');
    containerEl.setAttribute('role', 'status');
    containerEl.setAttribute('aria-live', 'polite');

    badgeEl = document.createElement('div');
    badgeEl.className = 'lvd-pill';
    badgeEl.setAttribute('part', 'badge');
    badgeEl.textContent = 'DUB';

    boxEl = document.createElement('div');
    boxEl.className = 'lvd-box';
    boxEl.setAttribute('part', 'box');

    originalEl = document.createElement('div');
    originalEl.className = 'lvd-original';
    originalEl.setAttribute('part', 'original');

    translatedEl = document.createElement('div');
    translatedEl.className = 'lvd-translated';
    translatedEl.setAttribute('part', 'translated');

    boxEl.append(originalEl, translatedEl);
    containerEl.append(badgeEl, boxEl);

    syncBannerEl = document.createElement('div');
    syncBannerEl.className = 'lvd-sync-banner';
    const spinner = document.createElement('span');
    spinner.className = 'lvd-spinner';
    const label = document.createElement('span');
    label.className = 'lvd-sync-label';
    syncBannerEl.append(spinner, label);

    miniBarEl = document.createElement('div');
    miniBarEl.className = 'lvd-mini';
    const miniDot = document.createElement('span');
    miniDot.className = 'lvd-mini-dot';
    miniLangEl = document.createElement('span');
    miniLangEl.textContent = 'DUB';
    miniCcBtn = document.createElement('button');
    miniCcBtn.type = 'button';
    miniCcBtn.className = 'lvd-mini-btn';
    miniCcBtn.textContent = 'CC';
    miniCcBtn.title = 'Toggle subtitles';
    miniCcBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.runtime.sendMessage({ type: 'MINI_TOGGLE_SUBTITLES' });
    });
    const miniStopBtn = document.createElement('button');
    miniStopBtn.type = 'button';
    miniStopBtn.className = 'lvd-mini-btn stop';
    miniStopBtn.textContent = 'Stop';
    miniStopBtn.title = 'Stop live dubbing';
    miniStopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.runtime.sendMessage({ type: 'MINI_STOP_DUBBING' });
    });
    miniBarEl.append(miniDot, miniLangEl, miniCcBtn, miniStopBtn);

    shadow.append(style, containerEl, syncBannerEl, miniBarEl);

    const mountTarget = document.fullscreenElement || document.documentElement;
    if (hostEl.parentElement !== mountTarget) {
      mountTarget.appendChild(hostEl);
    }
  }

  function findPrimaryVideoEl() {
    const videos = Array.from(document.querySelectorAll('video'));
    let best = null;
    let bestArea = 0;

    for (const v of videos) {
      if (v.dataset.lvdOverlay === '1') continue;
      const rect = v.getBoundingClientRect();
      if (rect.width < 160 || rect.height < 90) continue;
      if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
      const area = rect.width * rect.height;
      if (area > bestArea) {
        bestArea = area;
        best = v;
      }
    }

    return best;
  }

  function positionOverlay() {
    if (!containerEl) return;

    if (document.fullscreenElement) {
      containerEl.style.left = '50%';
      containerEl.style.bottom = '56px';
      containerEl.style.maxWidth = 'min(920px, 86vw)';
      if (syncBannerEl) {
        syncBannerEl.style.left = '50%';
        syncBannerEl.style.top = '50%';
      }
      if (miniBarEl) {
        miniBarEl.style.top = '16px';
        miniBarEl.style.right = '16px';
      }
      return;
    }

    const videoEl = findPrimaryVideoEl();
    const videoRect = videoEl ? videoEl.getBoundingClientRect() : null;
    if (videoRect) {
      const centerX = videoRect.left + videoRect.width / 2;
      const centerY = videoRect.top + videoRect.height / 2;
      const bottomOffset = Math.max(16, window.innerHeight - videoRect.bottom + 28);
      const maxWidth = Math.max(260, Math.min(820, videoRect.width - 32));
      containerEl.style.left = `${Math.round(centerX)}px`;
      containerEl.style.bottom = `${Math.round(bottomOffset)}px`;
      containerEl.style.maxWidth = `${Math.round(maxWidth)}px`;
      if (syncBannerEl) {
        syncBannerEl.style.left = `${Math.round(centerX)}px`;
        syncBannerEl.style.top = `${Math.round(centerY)}px`;
      }
      if (miniBarEl) {
        miniBarEl.style.top = `${Math.max(10, Math.round(videoRect.top + 12))}px`;
        miniBarEl.style.right = `${Math.max(10, Math.round(window.innerWidth - videoRect.right + 12))}px`;
      }
    } else {
      containerEl.style.left = '50%';
      containerEl.style.bottom = '48px';
      containerEl.style.maxWidth = 'min(820px, 88vw)';
      if (syncBannerEl) {
        syncBannerEl.style.left = '50%';
        syncBannerEl.style.top = '50%';
      }
      if (miniBarEl) {
        miniBarEl.style.top = '16px';
        miniBarEl.style.right = '16px';
      }
    }
  }

  function setSyncBanner(text) {
    syncBannerText = text || '';
    requestAnimationFrame(() => {
      ensureOverlay();
      positionOverlay();
      if (!syncBannerEl) return;
      const label = syncBannerEl.querySelector('.lvd-sync-label');
      if (syncBannerText) {
        if (label) label.textContent = syncBannerText;
        syncBannerEl.classList.add('visible');
      } else {
        syncBannerEl.classList.remove('visible');
      }
    });
  }

  function scheduleRender() {
    if (pendingRender) return;
    pendingRender = true;
    requestAnimationFrame(() => {
      pendingRender = false;
      ensureOverlay();
      positionOverlay();

      const fontSizeMap = {
        small: 'clamp(13px, 1.5vw, 18px)',
        medium: 'clamp(16px, 2.1vw, 24px)',
        large: 'clamp(20px, 2.7vw, 32px)'
      };
      translatedEl.style.fontSize = fontSizeMap[subtitleSize] || fontSizeMap.medium;
      if (boxEl) {
        const alpha = Math.max(0.15, Math.min(1, subtitleOpacity / 100));
        boxEl.style.background = `rgba(10, 12, 16, ${alpha.toFixed(2)})`;
      }
      if (miniBarEl) {
        miniBarEl.classList.toggle('active', dubActive);
        if (miniLangEl) {
          miniLangEl.textContent = currentLanguage ? `DUB · ${currentLanguage}` : 'DUB';
        }
        if (miniCcBtn) {
          miniCcBtn.classList.toggle('off', !enabled);
        }
      }

      if (!enabled || (!latestPayload.translated && !latestPayload.original)) {
        containerEl.classList.remove('visible');
        return;
      }

      badgeEl.textContent = currentLanguage ? `DUB · ${currentLanguage}` : 'DUB';

      if (showOriginal && latestPayload.original) {
        originalEl.textContent = latestPayload.original;
        originalEl.style.display = 'block';
      } else {
        originalEl.textContent = '';
        originalEl.style.display = 'none';
      }

      translatedEl.textContent = latestPayload.translated || latestPayload.original;
      containerEl.classList.add('visible');
    });
  }

  function clearOverlay() {
    dubActive = false;
    if (fadeTimer) {
      clearTimeout(fadeTimer);
      fadeTimer = null;
    }
    latestPayload = { translated: '', original: '' };
    if (containerEl || miniBarEl) {
      requestAnimationFrame(() => {
        if (containerEl) containerEl.classList.remove('visible');
        if (miniBarEl) miniBarEl.classList.remove('active');
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Lookahead Video Delay Player (captures video frames ahead so dubbed audio
  // plays in lip-sync with the delayed video)
  // ---------------------------------------------------------------------------
  const lookahead = {
    state: 'idle', // 'idle' | 'buffering' | 'playing'
    sourceVideo: null,
    overlayVideo: null,
    mediaSource: null,
    sourceBuffer: null,
    objectUrl: null,
    recorder: null,
    captureStream: null,
    chunkQueue: [],
    resizeObserver: null,
    bufferStartedAt: 0,
    firstSpeechOffsetSec: null,
    targetDelaySec: null,
    driftTimer: null,
    lastEvictAt: 0,
    seekingRestartTimer: null,
    boundHandlers: null,

    pickMimeType() {
      const candidates = [
        'video/webm;codecs=vp8',
        'video/webm;codecs=vp9',
        'video/webm'
      ];
      for (const mime of candidates) {
        if (
          typeof MediaRecorder !== 'undefined' &&
          typeof MediaSource !== 'undefined' &&
          MediaRecorder.isTypeSupported(mime) &&
          MediaSource.isTypeSupported(mime)
        ) {
          return mime;
        }
      }
      return null;
    },

    syncOverlayGeometry() {
      if (!this.sourceVideo || !this.overlayVideo) return;
      const src = this.sourceVideo;
      const ov = this.overlayVideo;
      requestAnimationFrame(() => {
        if (!this.sourceVideo || !this.overlayVideo) return;
        ov.style.left = `${src.offsetLeft}px`;
        ov.style.top = `${src.offsetTop}px`;
        ov.style.width = `${src.offsetWidth}px`;
        ov.style.height = `${src.offsetHeight}px`;
      });
    },

    flushQueue() {
      if (
        !this.sourceBuffer ||
        this.sourceBuffer.updating ||
        !this.mediaSource ||
        this.mediaSource.readyState !== 'open'
      ) {
        return;
      }

      // Periodically evict old video data behind playback head to keep RAM low
      const now = performance.now();
      if (
        this.state === 'playing' &&
        this.overlayVideo &&
        this.overlayVideo.currentTime > 12 &&
        now - this.lastEvictAt > 8000
      ) {
        this.lastEvictAt = now;
        try {
          this.sourceBuffer.remove(0, Math.max(0, this.overlayVideo.currentTime - 3));
          return;
        } catch {
          // Proceed to append if remove fails
        }
      }

      if (this.chunkQueue.length === 0) return;
      const nextChunk = this.chunkQueue.shift();
      try {
        this.sourceBuffer.appendBuffer(nextChunk);
      } catch (err) {
        console.warn('[Live Video Dubber] SourceBuffer append error:', err);
        this.chunkQueue.length = 0;
      }
    },

    start(targetVideo = null) {
      this.stop(false);

      const src = targetVideo || findPrimaryVideoEl();
      if (!src || !src.parentElement) return;

      const mimeType = this.pickMimeType();
      if (!mimeType) {
        console.warn('[Live Video Dubber] No supported WebM codec for lookahead sync.');
        return;
      }

      const captureFn = src.captureStream || src.mozCaptureStream;
      if (typeof captureFn !== 'function') {
        console.warn('[Live Video Dubber] video.captureStream() unavailable.');
        return;
      }

      let rawStream;
      try {
        rawStream = captureFn.call(src, 30);
      } catch (err) {
        console.warn('[Live Video Dubber] captureStream blocked (CORS/DRM):', err);
        return;
      }

      const videoTracks = rawStream.getVideoTracks();
      if (videoTracks.length === 0) return;

      this.sourceVideo = src;
      this.captureStream = new MediaStream(videoTracks);
      this.state = 'buffering';
      this.bufferStartedAt = performance.now();
      this.firstSpeechOffsetSec = null;
      this.chunkQueue = [];
      this.lastEvictAt = 0;

      // Create delayed overlay <video> mounted inside sourceVideo's parent so
      // native player controls stay visible and clickable on top.
      const ov = document.createElement('video');
      ov.dataset.lvdOverlay = '1';
      ov.muted = true;
      ov.playsInline = true;
      ov.controls = false;
      ov.style.cssText =
        'position:absolute;pointer-events:none;object-fit:contain;background:#000;z-index:1;margin:0;padding:0;';
      this.overlayVideo = ov;

      const parentStyle = window.getComputedStyle(src.parentElement);
      if (parentStyle.position === 'static') {
        src.parentElement.style.position = 'relative';
      }
      src.insertAdjacentElement('afterend', ov);
      this.syncOverlayGeometry();

      this.resizeObserver = new ResizeObserver(() => this.syncOverlayGeometry());
      this.resizeObserver.observe(src);

      this.mediaSource = new MediaSource();
      this.objectUrl = URL.createObjectURL(this.mediaSource);
      ov.src = this.objectUrl;

      this.mediaSource.addEventListener('sourceopen', () => {
        if (!this.mediaSource || this.mediaSource.readyState !== 'open') return;
        try {
          this.sourceBuffer = this.mediaSource.addSourceBuffer(mimeType);
          this.sourceBuffer.mode = 'segments';
          this.sourceBuffer.addEventListener('updateend', () => {
            this.flushQueue();
            // Ensure first frame is decoded and displayed while paused/buffering
            if (
              this.state === 'buffering' &&
              this.overlayVideo &&
              this.overlayVideo.readyState >= 1 &&
              this.overlayVideo.currentTime === 0
            ) {
              this.overlayVideo.currentTime = 0.01;
            }
          });
          this.flushQueue();
        } catch (err) {
          console.warn('[Live Video Dubber] Failed to init SourceBuffer:', err);
          this.stop(false);
        }
      });

      this.recorder = new MediaRecorder(this.captureStream, {
        mimeType,
        videoBitsPerSecond: 2500000
      });

      this.recorder.ondataavailable = async (event) => {
        if (!event.data || event.data.size === 0 || this.state === 'idle') return;
        try {
          const buf = await event.data.arrayBuffer();
          if (this.state === 'idle') return;
          this.chunkQueue.push(buf);
          this.flushQueue();
        } catch {
          // Ignore if stopped mid-read
        }
      };

      this.recorder.start(250);
      setSyncBanner('Syncing lips… buffering ahead');

      // Mirror user controls on the underlying video
      const onPause = () => {
        if (this.overlayVideo && !this.overlayVideo.paused) {
          this.overlayVideo.pause();
        }
      };
      const onPlay = async () => {
        if (this.state === 'playing' && this.overlayVideo && this.overlayVideo.paused) {
          try {
            await this.overlayVideo.play();
          } catch {
            // Ignore autoplay restriction
          }
        }
      };
      const onRateChange = () => {
        if (this.overlayVideo && this.sourceVideo) {
          this.overlayVideo.playbackRate = this.sourceVideo.playbackRate;
        }
      };
      const onSeeking = () => {
        if (this.seekingRestartTimer) clearTimeout(this.seekingRestartTimer);
        this.seekingRestartTimer = setTimeout(() => {
          if (this.sourceVideo && this.state !== 'idle') {
            this.start(this.sourceVideo);
          }
        }, 250);
      };

      src.addEventListener('pause', onPause);
      src.addEventListener('play', onPlay);
      src.addEventListener('ratechange', onRateChange);
      src.addEventListener('seeking', onSeeking);
      this.boundHandlers = { onPause, onPlay, onRateChange, onSeeking };
    },

    onSpeechStart() {
      if (this.state !== 'buffering') return;
      if (this.firstSpeechOffsetSec === null) {
        const elapsed = (performance.now() - this.bufferStartedAt) / 1000;
        this.firstSpeechOffsetSec = Math.max(0, elapsed - 0.15);
      }
    },

    async onDubStart() {
      if (this.state !== 'buffering' || !this.overlayVideo) return;

      this.state = 'playing';
      setSyncBanner('');

      const ov = this.overlayVideo;
      if (ov.buffered && ov.buffered.length > 0) {
        const start = ov.buffered.start(0);
        const end = ov.buffered.end(ov.buffered.length - 1);
        const target =
          this.firstSpeechOffsetSec !== null ? this.firstSpeechOffsetSec : start;
        ov.currentTime = Math.max(start, Math.min(Math.max(start, end - 0.2), target));
        this.targetDelaySec = Math.max(1.2, Math.min(8.5, end - ov.currentTime));
      }

      if (this.sourceVideo) {
        ov.playbackRate = this.sourceVideo.playbackRate || 1;
      }

      if (this.driftTimer) clearInterval(this.driftTimer);
      this.driftTimer = setInterval(() => this.correctDrift(), 1000);

      if (!this.sourceVideo || !this.sourceVideo.paused) {
        try {
          await ov.play();
        } catch (err) {
          console.warn('[Live Video Dubber] Delayed overlay play failed:', err);
        }
      }
    },

    correctDrift() {
      if (
        this.state !== 'playing' ||
        !this.overlayVideo ||
        !this.sourceVideo ||
        this.sourceVideo.paused ||
        this.targetDelaySec === null
      ) {
        return;
      }

      const ov = this.overlayVideo;
      if (!ov.buffered || ov.buffered.length === 0) return;

      const bufStart = ov.buffered.start(0);
      const bufEnd = ov.buffered.end(ov.buffered.length - 1);
      const actualDelay = bufEnd - ov.currentTime;
      const baseRate = this.sourceVideo.playbackRate || 1;
      const drift = actualDelay - this.targetDelaySec;

      // Hard recovery if tab throttling caused massive lag (> 10s)
      if (actualDelay > 10.0) {
        ov.currentTime = Math.max(bufStart, bufEnd - this.targetDelaySec);
        ov.playbackRate = baseRate;
        return;
      }

      // Gentle imperceptible playback-rate nudging to keep lips locked over long videos
      if (drift > 0.35) {
        ov.playbackRate = Math.min(2.0, baseRate * 1.04);
      } else if (drift < -0.35 && actualDelay > 0.5) {
        ov.playbackRate = Math.max(0.5, baseRate * 0.96);
      } else if (Math.abs(drift) < 0.18 && Math.abs(ov.playbackRate - baseRate) > 0.005) {
        ov.playbackRate = baseRate;
      }
    },

    stop(rewindSource = true) {
      if (this.driftTimer) {
        clearInterval(this.driftTimer);
        this.driftTimer = null;
      }
      this.targetDelaySec = null;
      if (this.seekingRestartTimer) {
        clearTimeout(this.seekingRestartTimer);
        this.seekingRestartTimer = null;
      }

      // Rewind the original video back to where the delayed overlay was so the user
      // doesn't skip ahead by 4-5 seconds when stopping dubbing.
      if (
        rewindSource &&
        this.state === 'playing' &&
        this.sourceVideo &&
        this.overlayVideo &&
        this.overlayVideo.buffered &&
        this.overlayVideo.buffered.length > 0
      ) {
        const bufEnd = this.overlayVideo.buffered.end(this.overlayVideo.buffered.length - 1);
        const delaySec = bufEnd - this.overlayVideo.currentTime;
        if (delaySec > 0.4 && delaySec < 15) {
          this.sourceVideo.currentTime = Math.max(0, this.sourceVideo.currentTime - delaySec);
        }
      }

      this.state = 'idle';
      setSyncBanner('');

      if (this.sourceVideo && this.boundHandlers) {
        this.sourceVideo.removeEventListener('pause', this.boundHandlers.onPause);
        this.sourceVideo.removeEventListener('play', this.boundHandlers.onPlay);
        this.sourceVideo.removeEventListener('ratechange', this.boundHandlers.onRateChange);
        this.sourceVideo.removeEventListener('seeking', this.boundHandlers.onSeeking);
      }
      this.boundHandlers = null;

      if (this.recorder) {
        try {
          if (this.recorder.state !== 'inactive') {
            this.recorder.stop();
          }
        } catch {
          // Ignore
        }
        this.recorder = null;
      }

      if (this.captureStream) {
        for (const track of this.captureStream.getTracks()) {
          track.stop();
        }
        this.captureStream = null;
      }

      if (this.resizeObserver) {
        this.resizeObserver.disconnect();
        this.resizeObserver = null;
      }

      if (this.overlayVideo) {
        try {
          this.overlayVideo.pause();
          this.overlayVideo.removeAttribute('src');
          this.overlayVideo.load();
          this.overlayVideo.remove();
        } catch {
          // Ignore
        }
        this.overlayVideo = null;
      }

      if (this.objectUrl) {
        URL.revokeObjectURL(this.objectUrl);
        this.objectUrl = null;
      }

      this.mediaSource = null;
      this.sourceBuffer = null;
      this.sourceVideo = null;
      this.chunkQueue = [];
      this.firstSpeechOffsetSec = null;
    }
  };

  function handleFullscreenChange() {
    if (hostEl) {
      const mountTarget = document.fullscreenElement || document.documentElement;
      if (hostEl.parentElement !== mountTarget) {
        mountTarget.appendChild(hostEl);
      }
    }
    requestAnimationFrame(positionOverlay);
    lookahead.syncOverlayGeometry();
  }

  document.addEventListener('fullscreenchange', handleFullscreenChange);
  document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
  window.addEventListener(
    'resize',
    () => {
      requestAnimationFrame(positionOverlay);
      lookahead.syncOverlayGeometry();
    },
    { passive: true }
  );
  window.addEventListener('scroll', () => requestAnimationFrame(positionOverlay), { passive: true });

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'SUBTITLE_CONFIG') {
      if (typeof message.active === 'boolean') dubActive = message.active;
      enabled = Boolean(message.enabled);
      showOriginal = Boolean(message.showOriginal);
      if (message.subtitleSize) subtitleSize = message.subtitleSize;
      if (typeof message.subtitleOpacity === 'number') subtitleOpacity = message.subtitleOpacity;
      if (message.language) currentLanguage = message.language;
      scheduleRender();
      return;
    }

    if (message.type === 'SUBTITLE_UPDATE') {
      if (message.language) currentLanguage = message.language;
      latestPayload = {
        translated: message.translated || '',
        original: message.original || ''
      };
      scheduleRender();

      if (fadeTimer) clearTimeout(fadeTimer);
      fadeTimer = setTimeout(() => {
        if (containerEl) {
          requestAnimationFrame(() => containerEl.classList.remove('visible'));
        }
      }, message.isFinal ? FADE_DELAY_MS : FADE_DELAY_MS + 3000);
      return;
    }

    if (message.type === 'SUBTITLE_CLEAR') {
      clearOverlay();
      return;
    }

    if (message.type === 'SYNC_INIT') {
      lookahead.start();
      return;
    }

    if (message.type === 'SYNC_SPEECH_START') {
      lookahead.onSpeechStart();
      return;
    }

    if (message.type === 'SYNC_DUB_START') {
      lookahead.onDubStart();
      return;
    }

    if (message.type === 'SYNC_STOP') {
      lookahead.stop(true);
    }
  });
})();
