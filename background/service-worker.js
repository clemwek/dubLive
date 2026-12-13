import { DEFAULT_SETTINGS, MSG } from '../shared/constants.js';

const OFFSCREEN_PATH = 'offscreen/offscreen.html';

const IDLE_STATE = {
  status: 'idle',
  tabId: null,
  tabTitle: '',
  targetLanguage: DEFAULT_SETTINGS.targetLanguage,
  error: null
};

async function getSessionState() {
  const { sessionState } = await chrome.storage.session.get('sessionState');
  return sessionState || { ...IDLE_STATE };
}

async function setSessionState(patch) {
  const current = await getSessionState();
  const next = { ...current, ...patch };
  await chrome.storage.session.set({ sessionState: next });
  await updateBadge(next.status);
  try {
    await chrome.runtime.sendMessage({ type: MSG.STATE_CHANGED, state: next });
  } catch {
    // Popup is likely closed
  }
  return next;
}

async function updateBadge(status) {
  try {
    if (status === 'active') {
      await chrome.action.setBadgeText({ text: 'DUB' });
      await chrome.action.setBadgeBackgroundColor({ color: '#10B981' });
    } else if (status === 'starting') {
      await chrome.action.setBadgeText({ text: '...' });
      await chrome.action.setBadgeBackgroundColor({ color: '#F59E0B' });
    } else {
      await chrome.action.setBadgeText({ text: '' });
    }
  } catch (err) {
    console.warn('[Live Video Dubber] Badge update failed:', err);
  }
}

async function hasOffscreenDocument() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_PATH)]
  });
  return contexts.length > 0;
}

async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: ['USER_MEDIA', 'AUDIO_PLAYBACK'],
    justification: 'Capture tab audio, stream to Gemini Live for real-time translation, and play dubbed speech.'
  });
}

async function closeOffscreenDocument() {
  if (!(await hasOffscreenDocument())) return;
  try {
    await chrome.offscreen.closeDocument();
  } catch (err) {
    console.warn('[Live Video Dubber] Failed to close offscreen document:', err);
  }
}

async function sendToTab(tabId, message) {
  if (!tabId) return;
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch {
    // Tab navigated away or content script not injected
  }
}

async function stopDubbing(errorMessage = null) {
  const state = await getSessionState();
  if (state.status === 'stopping') return state;

  const previousTabId = state.tabId;
  await setSessionState({ status: 'stopping' });

  try {
    if (await hasOffscreenDocument()) {
      try {
        await chrome.runtime.sendMessage({ type: MSG.OFFSCREEN_STOP });
      } catch {
        // Offscreen document may already be closed
      }
      await closeOffscreenDocument();
    }
    if (previousTabId) {
      await sendToTab(previousTabId, { type: MSG.SUBTITLE_CLEAR });
      await sendToTab(previousTabId, { type: MSG.SYNC_STOP });
    }
  } finally {
    await setSessionState({
      ...IDLE_STATE,
      error: errorMessage
    });
  }

  return getSessionState();
}

async function startDubbing({ tabId, tabTitle, streamId, settings }) {
  const current = await getSessionState();

  // State lock: ignore rapid clicks during transitions
  if (current.status === 'starting' || current.status === 'stopping') {
    return { ok: false, error: 'Already transitioning state. Please wait a moment.' };
  }

  // Stop any existing active session first
  if (current.status === 'active') {
    await stopDubbing();
  }

  await setSessionState({
    status: 'starting',
    tabId,
    tabTitle: tabTitle || '',
    targetLanguage: settings.targetLanguage,
    error: null
  });

  try {
    await ensureOffscreenDocument();

    const response = await chrome.runtime.sendMessage({
      type: MSG.OFFSCREEN_START,
      config: {
        streamId,
        apiKey: settings.apiKey,
        targetLanguage: settings.targetLanguage,
        voiceName: settings.voiceName,
        model: settings.model,
        splitBackground: settings.splitBackground,
        backgroundVolume: settings.backgroundVolume,
        originalVolume: settings.originalVolume,
        dubbedVolume: settings.dubbedVolume,
        lipSyncEnabled: settings.lipSyncEnabled
      }
    });

    if (!response?.ok) {
      throw new Error(response?.error || 'Audio engine failed to start.');
    }

    await setSessionState({
      status: 'active',
      tabId,
      tabTitle: tabTitle || '',
      targetLanguage: settings.targetLanguage,
      error: null
    });

    await sendToTab(tabId, {
      type: MSG.SUBTITLE_CONFIG,
      enabled: settings.subtitlesEnabled,
      showOriginal: settings.showOriginalSubtitle,
      language: settings.targetLanguage
    });

    if (settings.lipSyncEnabled) {
      await sendToTab(tabId, { type: MSG.SYNC_INIT });
    }

    return { ok: true };
  } catch (err) {
    const message = err?.message || 'Failed to start live dubbing.';
    await stopDubbing(message);
    return { ok: false, error: message };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === MSG.GET_STATE) {
    (async () => {
      const state = await getSessionState();
      sendResponse({ state });
    })();
    return true;
  }

  if (message.type === MSG.START_DUBBING) {
    (async () => {
      const result = await startDubbing(message);
      sendResponse(result);
    })();
    return true;
  }

  if (message.type === MSG.STOP_DUBBING) {
    (async () => {
      await stopDubbing(null);
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message.type === MSG.UPDATE_AUDIO_SETTINGS) {
    (async () => {
      const state = await getSessionState();
      if (state.status === 'active' || state.status === 'starting') {
        try {
          await chrome.runtime.sendMessage({
            type: MSG.OFFSCREEN_UPDATE_AUDIO,
            splitBackground: message.splitBackground,
            backgroundVolume: message.backgroundVolume,
            originalVolume: message.originalVolume,
            dubbedVolume: message.dubbedVolume,
            lipSyncEnabled: message.lipSyncEnabled
          });
        } catch {
          // Offscreen may not be ready
        }
        if (state.tabId) {
          await sendToTab(state.tabId, {
            type: MSG.SUBTITLE_CONFIG,
            enabled: message.subtitlesEnabled,
            showOriginal: message.showOriginalSubtitle,
            language: state.targetLanguage
          });
          if (typeof message.lipSyncEnabled === 'boolean') {
            await sendToTab(state.tabId, {
              type: message.lipSyncEnabled ? MSG.SYNC_INIT : MSG.SYNC_STOP
            });
          }
        }
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message.type === MSG.OFFSCREEN_SUBTITLE) {
    (async () => {
      const state = await getSessionState();
      if (state.status !== 'active' || !state.tabId) return;
      const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
      if (!stored.subtitlesEnabled) return;

      await sendToTab(state.tabId, {
        type: MSG.SUBTITLE_UPDATE,
        translated: message.translated,
        original: stored.showOriginalSubtitle ? message.original : '',
        isFinal: message.isFinal,
        language: state.targetLanguage
      });
    })();
    return;
  }

  if (message.type === MSG.OFFSCREEN_SPEECH_START) {
    (async () => {
      const state = await getSessionState();
      if (state.status !== 'active' || !state.tabId) return;
      await sendToTab(state.tabId, { type: MSG.SYNC_SPEECH_START });
    })();
    return;
  }

  if (message.type === MSG.OFFSCREEN_DUB_START) {
    (async () => {
      const state = await getSessionState();
      if (state.status !== 'active' || !state.tabId) return;
      await sendToTab(state.tabId, { type: MSG.SYNC_DUB_START });
    })();
    return;
  }

  if (message.type === MSG.OFFSCREEN_ERROR) {
    (async () => {
      await stopDubbing(message.error || 'Live dubbing connection lost.');
    })();
    return;
  }
});

// Clean up automatically if the dubbed tab is closed
chrome.tabs.onRemoved.addListener(async (closedTabId) => {
  const state = await getSessionState();
  if (state.tabId === closedTabId && state.status !== 'idle') {
    await stopDubbing(null);
  }
});

// Clear stale session state on browser/extension startup
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.session.set({ sessionState: { ...IDLE_STATE } });
  await updateBadge('idle');
});
