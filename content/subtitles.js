(() => {
  if (window.__liveVideoDubberInstalled) return;
  window.__liveVideoDubberInstalled = true;

  const HOST_ID = 'live-video-dubber-subtitle-host';
  const FADE_DELAY_MS = 5000;

  let enabled = true;
  let showOriginal = false;
  let currentLanguage = '';
  let fadeTimer = null;
  let pendingRender = false;
  let latestPayload = { translated: '', original: '' };

  let hostEl = null;
  let containerEl = null;
  let badgeEl = null;
  let originalEl = null;
  let translatedEl = null;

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

    const boxEl = document.createElement('div');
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
    shadow.append(style, containerEl);

    const mountTarget = document.fullscreenElement || document.documentElement;
    if (hostEl.parentElement !== mountTarget) {
      mountTarget.appendChild(hostEl);
    }
  }

  function findPrimaryVideo() {
    const videos = Array.from(document.querySelectorAll('video'));
    let best = null;
    let bestArea = 0;

    for (const v of videos) {
      const rect = v.getBoundingClientRect();
      if (rect.width < 160 || rect.height < 90) continue;
      if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
      const area = rect.width * rect.height;
      if (area > bestArea) {
        bestArea = area;
        best = { rect, area };
      }
    }

    return best ? best.rect : null;
  }

  function positionOverlay() {
    if (!containerEl) return;

    if (document.fullscreenElement) {
      containerEl.style.left = '50%';
      containerEl.style.bottom = '56px';
      containerEl.style.maxWidth = 'min(920px, 86vw)';
      return;
    }

    const videoRect = findPrimaryVideo();
    if (videoRect) {
      const centerX = videoRect.left + videoRect.width / 2;
      const bottomOffset = Math.max(16, window.innerHeight - videoRect.bottom + 28);
      const maxWidth = Math.max(260, Math.min(820, videoRect.width - 32));
      containerEl.style.left = `${Math.round(centerX)}px`;
      containerEl.style.bottom = `${Math.round(bottomOffset)}px`;
      containerEl.style.maxWidth = `${Math.round(maxWidth)}px`;
    } else {
      containerEl.style.left = '50%';
      containerEl.style.bottom = '48px';
      containerEl.style.maxWidth = 'min(820px, 88vw)';
    }
  }

  function scheduleRender() {
    if (pendingRender) return;
    pendingRender = true;
    requestAnimationFrame(() => {
      pendingRender = false;
      ensureOverlay();
      positionOverlay();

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
    if (fadeTimer) {
      clearTimeout(fadeTimer);
      fadeTimer = null;
    }
    latestPayload = { translated: '', original: '' };
    if (containerEl) {
      requestAnimationFrame(() => {
        containerEl.classList.remove('visible');
      });
    }
  }

  function handleFullscreenChange() {
    if (!hostEl) return;
    const mountTarget = document.fullscreenElement || document.documentElement;
    if (hostEl.parentElement !== mountTarget) {
      mountTarget.appendChild(hostEl);
    }
    requestAnimationFrame(positionOverlay);
  }

  document.addEventListener('fullscreenchange', handleFullscreenChange);
  document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
  window.addEventListener('resize', () => requestAnimationFrame(positionOverlay), { passive: true });
  window.addEventListener('scroll', () => requestAnimationFrame(positionOverlay), { passive: true });

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'SUBTITLE_CONFIG') {
      enabled = Boolean(message.enabled);
      showOriginal = Boolean(message.showOriginal);
      if (message.language) currentLanguage = message.language;
      if (!enabled) {
        clearOverlay();
      } else {
        scheduleRender();
      }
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
    }
  });
})();
