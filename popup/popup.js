import { DEFAULT_SETTINGS, LANGUAGES, MODELS, MSG, VOICES } from '../shared/constants.js';

const els = {
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText'),
  statusPill: document.getElementById('statusPill'),
  errorBanner: document.getElementById('errorBanner'),
  languageSelect: document.getElementById('languageSelect'),
  voiceSelect: document.getElementById('voiceSelect'),
  toggleBtn: document.getElementById('toggleBtn'),
  toggleBtnLabel: document.getElementById('toggleBtnLabel'),
  meterRow: document.getElementById('meterRow'),
  meterFill: document.getElementById('meterFill'),
  dubMeterFill: document.getElementById('dubMeterFill'),
  debugLine: document.getElementById('debugLine'),
  splitBackground: document.getElementById('splitBackground'),
  backgroundVolumeRow: document.getElementById('backgroundVolumeRow'),
  backgroundVolume: document.getElementById('backgroundVolume'),
  backgroundVolumeValue: document.getElementById('backgroundVolumeValue'),
  originalVolumeRow: document.getElementById('originalVolumeRow'),
  originalVolume: document.getElementById('originalVolume'),
  originalVolumeValue: document.getElementById('originalVolumeValue'),
  dubbedVolume: document.getElementById('dubbedVolume'),
  dubbedVolumeValue: document.getElementById('dubbedVolumeValue'),
  lipSyncEnabled: document.getElementById('lipSyncEnabled'),
  subtitlesEnabled: document.getElementById('subtitlesEnabled'),
  showOriginalSubtitle: document.getElementById('showOriginalSubtitle'),
  showOriginalRow: document.getElementById('showOriginalRow'),
  apiDetails: document.getElementById('apiDetails'),
  keyBadge: document.getElementById('keyBadge'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  toggleKeyBtn: document.getElementById('toggleKeyBtn'),
  modelInput: document.getElementById('modelInput'),
  modelPresets: document.getElementById('modelPresets')
};

let currentState = { status: 'idle', tabId: null, tabTitle: '', error: null };

function populateSelects() {
  for (const lang of LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = lang;
    opt.textContent = lang;
    els.languageSelect.appendChild(opt);
  }

  for (const voice of VOICES) {
    const opt = document.createElement('option');
    opt.value = voice.id;
    opt.textContent = voice.label;
    els.voiceSelect.appendChild(opt);
  }

  for (const model of MODELS) {
    const opt = document.createElement('option');
    opt.value = model.id;
    opt.label = model.label;
    els.modelPresets.appendChild(opt);
  }
}

function showError(message) {
  if (!message) {
    els.errorBanner.hidden = true;
    els.errorBanner.textContent = '';
    return;
  }
  els.errorBanner.textContent = message;
  els.errorBanner.hidden = false;
}

function updateVolumeLabels() {
  const bg = Number(els.backgroundVolume.value);
  els.backgroundVolumeValue.textContent = bg === 0 ? '0% (Muted)' : `${bg}%`;
  const orig = Number(els.originalVolume.value);
  els.originalVolumeValue.textContent = orig === 0 ? '0% (Muted)' : `${orig}%`;
  els.dubbedVolumeValue.textContent = `${els.dubbedVolume.value}%`;
}

function updateSplitUiState() {
  const split = els.splitBackground.checked;
  els.backgroundVolumeRow.hidden = !split;
  els.originalVolumeRow.hidden = split;
}

function updateKeyBadge() {
  const hasKey = els.apiKeyInput.value.trim().length > 0;
  els.keyBadge.textContent = hasKey ? 'Saved' : 'Not set';
  els.keyBadge.classList.toggle('ready', hasKey);
}

function updateSubtitleToggleState() {
  const enabled = els.subtitlesEnabled.checked;
  els.showOriginalSubtitle.disabled = !enabled;
  els.showOriginalRow.style.opacity = enabled ? '1' : '0.5';
}

function renderState(state) {
  currentState = state;
  const { status, tabTitle, targetLanguage, error } = state;

  els.statusDot.className = 'brand-dot';
  els.statusPill.className = 'status-pill';
  els.toggleBtn.classList.remove('stop');

  const isBusy = status === 'starting' || status === 'stopping';
  const isActive = status === 'active';

  els.toggleBtn.disabled = isBusy;
  els.languageSelect.disabled = isActive || isBusy;
  els.voiceSelect.disabled = isActive || isBusy;
  els.meterRow.hidden = !isActive;

  if (isActive) {
    els.statusDot.classList.add('active');
    els.statusPill.classList.add('active');
    els.statusPill.textContent = 'Live';
    els.statusText.textContent = tabTitle
      ? `Dubbing to ${targetLanguage}: ${tabTitle}`
      : `Dubbing live to ${targetLanguage}`;
    els.toggleBtn.classList.add('stop');
    els.toggleBtnLabel.textContent = 'Stop Live Dubbing';
  } else if (status === 'starting') {
    els.statusDot.classList.add('starting');
    els.statusPill.classList.add('starting');
    els.statusPill.textContent = 'Connecting';
    els.statusText.textContent = 'Connecting to Gemini Live...';
    els.toggleBtnLabel.textContent = 'Connecting...';
  } else if (status === 'stopping') {
    els.statusPill.textContent = 'Stopping';
    els.statusText.textContent = 'Stopping dubbing...';
    els.toggleBtnLabel.textContent = 'Stopping...';
  } else {
    els.statusPill.textContent = 'Idle';
    els.statusText.textContent = 'Ready to dub this tab';
    els.toggleBtnLabel.textContent = 'Start Live Dubbing';
    els.meterFill.style.width = '0%';
    els.dubMeterFill.style.width = '0%';
    els.debugLine.textContent = 'Sent: 0 · Recv: 0';
  }

  if (error) {
    showError(error);
  }
}

async function readSettings() {
  return chrome.storage.local.get(DEFAULT_SETTINGS);
}

async function saveSettings(patch) {
  await chrome.storage.local.set(patch);
}

async function pushLiveAudioSettings() {
  const splitBackground = els.splitBackground.checked;
  const backgroundVolume = Number(els.backgroundVolume.value);
  const originalVolume = Number(els.originalVolume.value);
  const dubbedVolume = Number(els.dubbedVolume.value);
  const lipSyncEnabled = els.lipSyncEnabled.checked;
  const subtitlesEnabled = els.subtitlesEnabled.checked;
  const showOriginalSubtitle = els.showOriginalSubtitle.checked;

  await saveSettings({
    splitBackground,
    backgroundVolume,
    originalVolume,
    dubbedVolume,
    lipSyncEnabled,
    subtitlesEnabled,
    showOriginalSubtitle
  });

  try {
    await chrome.runtime.sendMessage({
      type: MSG.UPDATE_AUDIO_SETTINGS,
      splitBackground,
      backgroundVolume,
      originalVolume,
      dubbedVolume,
      lipSyncEnabled,
      subtitlesEnabled,
      showOriginalSubtitle
    });
  } catch {
    // Ignore if worker not active
  }
}

function isCapturableUrl(url) {
  if (!url) return false;
  return (
    !url.startsWith('chrome://') &&
    !url.startsWith('chrome-extension://') &&
    !url.startsWith('edge://') &&
    !url.startsWith('about:') &&
    !url.startsWith('https://chromewebstore.google.com/')
  );
}

async function handleToggleClick() {
  showError(null);

  if (currentState.status === 'active') {
    await chrome.runtime.sendMessage({ type: MSG.STOP_DUBBING });
    return;
  }

  const settings = await readSettings();
  const apiKey = (settings.apiKey || '').trim();
  if (!apiKey) {
    els.apiDetails.open = true;
    els.apiKeyInput.focus();
    showError('Please enter your Gemini API key in Settings below first.');
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !isCapturableUrl(tab.url)) {
    showError('Open a webpage with a playing video (e.g. YouTube) to start live dubbing.');
    return;
  }

  els.toggleBtn.disabled = true;
  els.toggleBtnLabel.textContent = 'Starting...';

  try {
    // Inject subtitle overlay into the active tab (best-effort)
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content/subtitles.js']
      });
    } catch (scriptErr) {
      console.warn('[Live Video Dubber] Could not inject subtitle overlay:', scriptErr);
    }

    // Acquire tabCapture stream ID directly inside the popup click gesture
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });

    const response = await chrome.runtime.sendMessage({
      type: MSG.START_DUBBING,
      tabId: tab.id,
      tabTitle: tab.title || '',
      streamId,
      settings: {
        ...settings,
        apiKey,
        model: (settings.model || DEFAULT_SETTINGS.model).trim() || DEFAULT_SETTINGS.model
      }
    });

    if (!response?.ok) {
      showError(response?.error || 'Could not start live dubbing.');
    }
  } catch (err) {
    showError(err?.message || 'Failed to capture tab audio.');
  } finally {
    const res = await chrome.runtime.sendMessage({ type: MSG.GET_STATE });
    if (res?.state) renderState(res.state);
  }
}

async function init() {
  populateSelects();

  const settings = await readSettings();
  els.languageSelect.value = settings.targetLanguage;
  els.voiceSelect.value = settings.voiceName;
  els.splitBackground.checked = Boolean(settings.splitBackground);
  els.backgroundVolume.value = String(settings.backgroundVolume);
  els.originalVolume.value = String(settings.originalVolume);
  els.dubbedVolume.value = String(settings.dubbedVolume);
  els.lipSyncEnabled.checked = Boolean(settings.lipSyncEnabled);
  els.subtitlesEnabled.checked = Boolean(settings.subtitlesEnabled);
  els.showOriginalSubtitle.checked = Boolean(settings.showOriginalSubtitle);
  els.apiKeyInput.value = settings.apiKey || '';
  els.modelInput.value = settings.model || DEFAULT_SETTINGS.model;

  updateVolumeLabels();
  updateSplitUiState();
  updateKeyBadge();
  updateSubtitleToggleState();

  // Open settings automatically on first run if API key is missing
  if (!settings.apiKey) {
    els.apiDetails.open = true;
  }

  const res = await chrome.runtime.sendMessage({ type: MSG.GET_STATE });
  if (res?.state) {
    renderState(res.state);
  }

  els.toggleBtn.addEventListener('click', handleToggleClick);

  els.languageSelect.addEventListener('change', async () => {
    await saveSettings({ targetLanguage: els.languageSelect.value });
  });

  els.voiceSelect.addEventListener('change', async () => {
    await saveSettings({ voiceName: els.voiceSelect.value });
  });

  els.splitBackground.addEventListener('change', () => {
    updateSplitUiState();
    pushLiveAudioSettings();
  });

  els.backgroundVolume.addEventListener('input', () => {
    updateVolumeLabels();
    pushLiveAudioSettings();
  });

  els.originalVolume.addEventListener('input', () => {
    updateVolumeLabels();
    pushLiveAudioSettings();
  });

  els.dubbedVolume.addEventListener('input', () => {
    updateVolumeLabels();
    pushLiveAudioSettings();
  });

  els.lipSyncEnabled.addEventListener('change', () => {
    pushLiveAudioSettings();
  });

  els.subtitlesEnabled.addEventListener('change', () => {
    updateSubtitleToggleState();
    pushLiveAudioSettings();
  });

  els.showOriginalSubtitle.addEventListener('change', () => {
    pushLiveAudioSettings();
  });

  els.apiKeyInput.addEventListener('input', async () => {
    updateKeyBadge();
    await saveSettings({ apiKey: els.apiKeyInput.value.trim() });
  });

  els.modelInput.addEventListener('input', async () => {
    await saveSettings({ model: els.modelInput.value.trim() || DEFAULT_SETTINGS.model });
  });

  els.toggleKeyBtn.addEventListener('click', () => {
    const isHidden = els.apiKeyInput.type === 'password';
    els.apiKeyInput.type = isHidden ? 'text' : 'password';
    els.toggleKeyBtn.textContent = isHidden ? 'Hide' : 'Show';
    els.toggleKeyBtn.setAttribute('aria-label', isHidden ? 'Hide API key' : 'Show API key');
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === MSG.STATE_CHANGED && message.state) {
      renderState(message.state);
    } else if (message.type === MSG.OFFSCREEN_LEVEL && currentState.status === 'active') {
      const pct = Math.min(100, Math.round((message.rms || 0) * 380));
      const dubPct = Math.min(100, Math.round((message.dubRms || 0) * 380));
      els.meterFill.style.width = `${pct}%`;
      els.dubMeterFill.style.width = `${dubPct}%`;
      els.debugLine.textContent = `Sent: ${message.chunksSent ?? 0} · Recv: ${message.audioChunksReceived ?? 0} · ${message.audioState ?? ''}`;
    }
  });
}

document.addEventListener('DOMContentLoaded', init);
