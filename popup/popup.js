import { DEFAULT_SETTINGS, LANGUAGES, MODELS, MSG, VOICES } from '../shared/constants.js';

const GEMINI_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const els = {
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText'),
  statusPill: document.getElementById('statusPill'),
  errorBanner: document.getElementById('errorBanner'),
  sourceLanguageSelect: document.getElementById('sourceLanguageSelect'),
  languageSelect: document.getElementById('languageSelect'),
  voiceSelect: document.getElementById('voiceSelect'),
  contextHintInput: document.getElementById('contextHintInput'),
  toggleBtn: document.getElementById('toggleBtn'),
  toggleBtnLabel: document.getElementById('toggleBtnLabel'),
  meterRow: document.getElementById('meterRow'),
  meterFill: document.getElementById('meterFill'),
  dubMeterFill: document.getElementById('dubMeterFill'),
  debugLine: document.getElementById('debugLine'),
  splitBackground: document.getElementById('splitBackground'),
  backgroundControls: document.getElementById('backgroundControls'),
  backgroundVolume: document.getElementById('backgroundVolume'),
  backgroundVolumeValue: document.getElementById('backgroundVolumeValue'),
  vocalSuppression: document.getElementById('vocalSuppression'),
  vocalSuppressionValue: document.getElementById('vocalSuppressionValue'),
  duckingDepth: document.getElementById('duckingDepth'),
  duckingDepthValue: document.getElementById('duckingDepthValue'),
  originalVolumeRow: document.getElementById('originalVolumeRow'),
  originalVolume: document.getElementById('originalVolume'),
  originalVolumeValue: document.getElementById('originalVolumeValue'),
  dubbedVolume: document.getElementById('dubbedVolume'),
  dubbedVolumeValue: document.getElementById('dubbedVolumeValue'),
  lipSyncEnabled: document.getElementById('lipSyncEnabled'),
  subtitlesEnabled: document.getElementById('subtitlesEnabled'),
  showOriginalSubtitle: document.getElementById('showOriginalSubtitle'),
  showOriginalRow: document.getElementById('showOriginalRow'),
  subtitleSizeSelect: document.getElementById('subtitleSizeSelect'),
  subtitleOpacity: document.getElementById('subtitleOpacity'),
  subtitleOpacityValue: document.getElementById('subtitleOpacityValue'),
  exportSrtBtn: document.getElementById('exportSrtBtn'),
  exportTxtBtn: document.getElementById('exportTxtBtn'),
  apiDetails: document.getElementById('apiDetails'),
  keyBadge: document.getElementById('keyBadge'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  toggleKeyBtn: document.getElementById('toggleKeyBtn'),
  modelInput: document.getElementById('modelInput'),
  modelPresets: document.getElementById('modelPresets'),
  testConnBtn: document.getElementById('testConnBtn'),
  testConnStatus: document.getElementById('testConnStatus')
};

let currentState = { status: 'idle', tabId: null, tabTitle: '', error: null };

function populateSelects() {
  const autoOpt = document.createElement('option');
  autoOpt.value = 'Auto-detect';
  autoOpt.textContent = 'Auto-detect';
  els.sourceLanguageSelect.appendChild(autoOpt);

  for (const lang of LANGUAGES) {
    const srcOpt = document.createElement('option');
    srcOpt.value = lang;
    srcOpt.textContent = lang;
    els.sourceLanguageSelect.appendChild(srcOpt);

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
  els.vocalSuppressionValue.textContent = `${els.vocalSuppression.value}%`;
  els.duckingDepthValue.textContent = `${els.duckingDepth.value}%`;
  const orig = Number(els.originalVolume.value);
  els.originalVolumeValue.textContent = orig === 0 ? '0% (Muted)' : `${orig}%`;
  els.dubbedVolumeValue.textContent = `${els.dubbedVolume.value}%`;
  els.subtitleOpacityValue.textContent = `${els.subtitleOpacity.value}%`;
}

function updateSplitUiState() {
  const split = els.splitBackground.checked;
  els.backgroundControls.hidden = !split;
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
  const isActive = status === 'active' || status === 'reconnecting';

  els.toggleBtn.disabled = isBusy;
  els.sourceLanguageSelect.disabled = isActive || isBusy;
  els.languageSelect.disabled = isActive || isBusy;
  els.voiceSelect.disabled = isActive || isBusy;
  els.contextHintInput.disabled = isActive || isBusy;
  els.meterRow.hidden = !isActive;

  if (status === 'active') {
    els.statusDot.classList.add('active');
    els.statusPill.classList.add('active');
    els.statusPill.textContent = 'Live';
    els.statusText.textContent = tabTitle
      ? `Dubbing to ${targetLanguage}: ${tabTitle}`
      : `Dubbing live to ${targetLanguage}`;
    els.toggleBtn.classList.add('stop');
    els.toggleBtnLabel.textContent = 'Stop Live Dubbing';
  } else if (status === 'reconnecting') {
    els.statusDot.classList.add('starting');
    els.statusPill.classList.add('starting');
    els.statusPill.textContent = 'Reconnecting';
    els.statusText.textContent = `Reconnecting to Gemini Live (attempt ${state.reconnectAttempt || 1})...`;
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
  const vocalSuppression = Number(els.vocalSuppression.value);
  const duckingDepth = Number(els.duckingDepth.value);
  const originalVolume = Number(els.originalVolume.value);
  const dubbedVolume = Number(els.dubbedVolume.value);
  const lipSyncEnabled = els.lipSyncEnabled.checked;
  const subtitlesEnabled = els.subtitlesEnabled.checked;
  const showOriginalSubtitle = els.showOriginalSubtitle.checked;
  const subtitleSize = els.subtitleSizeSelect.value;
  const subtitleOpacity = Number(els.subtitleOpacity.value);

  await saveSettings({
    splitBackground,
    backgroundVolume,
    vocalSuppression,
    duckingDepth,
    originalVolume,
    dubbedVolume,
    lipSyncEnabled,
    subtitlesEnabled,
    showOriginalSubtitle,
    subtitleSize,
    subtitleOpacity
  });

  try {
    await chrome.runtime.sendMessage({
      type: MSG.UPDATE_AUDIO_SETTINGS,
      splitBackground,
      backgroundVolume,
      vocalSuppression,
      duckingDepth,
      originalVolume,
      dubbedVolume,
      lipSyncEnabled,
      subtitlesEnabled,
      showOriginalSubtitle,
      subtitleSize,
      subtitleOpacity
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

  if (currentState.status === 'active' || currentState.status === 'reconnecting') {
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
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content/subtitles.js']
      });
    } catch (scriptErr) {
      console.warn('[Live Video Dubber] Could not inject subtitle overlay:', scriptErr);
    }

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

async function handleTestConnection() {
  const apiKey = els.apiKeyInput.value.trim();
  const model = els.modelInput.value.trim() || DEFAULT_SETTINGS.model;

  els.testConnStatus.className = 'test-conn-status';
  if (!apiKey) {
    els.testConnStatus.classList.add('err');
    els.testConnStatus.textContent = 'Enter an API key first';
    return;
  }

  els.testConnBtn.disabled = true;
  els.testConnStatus.textContent = 'Testing...';

  const normalizedModel = model.startsWith('models/') ? model : `models/${model}`;
  const wsUrl = `${GEMINI_WS_BASE}?key=${encodeURIComponent(apiKey)}`;

  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // Ignore
          }
          reject(new Error('Timed out'));
        }
      }, 8000);

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            setup: {
              model: normalizedModel,
              generationConfig: { responseModalities: ['AUDIO'] }
            }
          })
        );
      };

      ws.onmessage = async (event) => {
        try {
          const text = typeof event.data === 'string' ? event.data : await event.data.text();
          const parsed = JSON.parse(text);
          if (parsed.setupComplete && !settled) {
            settled = true;
            clearTimeout(timer);
            ws.close(1000, 'Test complete');
            resolve();
          }
        } catch {
          // Ignore parse issues during test
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('Connection error'));
        }
      };

      ws.onclose = (event) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error(event.reason || `Closed (${event.code})`));
        }
      };
    });

    els.testConnStatus.classList.add('ok');
    els.testConnStatus.textContent = 'Connected!';
  } catch (err) {
    els.testConnStatus.classList.add('err');
    els.testConnStatus.textContent = err?.message || 'Failed';
  } finally {
    els.testConnBtn.disabled = false;
  }
}

function formatSrtTime(ms) {
  const totalMs = Math.max(0, Math.round(ms));
  const hours = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

async function exportTranscript(format) {
  showError(null);
  const res = await chrome.runtime.sendMessage({ type: MSG.GET_TRANSCRIPT });
  const entries = res?.entries || [];

  if (entries.length === 0) {
    showError('No transcript recorded yet for this session.');
    return;
  }

  let content = '';
  if (format === 'srt') {
    content = entries
      .map(
        (e, idx) =>
          `${idx + 1}\n${formatSrtTime(e.startMs)} --> ${formatSrtTime(e.endMs)}\n${e.translated || e.original}\n`
      )
      .join('\n');
  } else {
    content = entries
      .map((e) => {
        const ts = formatSrtTime(e.startMs).slice(0, 8);
        return e.original && e.translated
          ? `[${ts}] ${e.translated}\n       (${e.original})`
          : `[${ts}] ${e.translated || e.original}`;
      })
      .join('\n');
  }

  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `live-dub-transcript.${format}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function init() {
  populateSelects();

  const settings = await readSettings();
  els.sourceLanguageSelect.value = settings.sourceLanguage || 'Auto-detect';
  els.languageSelect.value = settings.targetLanguage;
  els.voiceSelect.value = settings.voiceName;
  els.contextHintInput.value = settings.contextHint || '';
  els.splitBackground.checked = Boolean(settings.splitBackground);
  els.backgroundVolume.value = String(settings.backgroundVolume);
  els.vocalSuppression.value = String(settings.vocalSuppression ?? 85);
  els.duckingDepth.value = String(settings.duckingDepth ?? 55);
  els.originalVolume.value = String(settings.originalVolume);
  els.dubbedVolume.value = String(settings.dubbedVolume);
  els.lipSyncEnabled.checked = Boolean(settings.lipSyncEnabled);
  els.subtitlesEnabled.checked = Boolean(settings.subtitlesEnabled);
  els.showOriginalSubtitle.checked = Boolean(settings.showOriginalSubtitle);
  els.subtitleSizeSelect.value = settings.subtitleSize || 'medium';
  els.subtitleOpacity.value = String(settings.subtitleOpacity ?? 84);
  els.apiKeyInput.value = settings.apiKey || '';
  els.modelInput.value = settings.model || DEFAULT_SETTINGS.model;

  updateVolumeLabels();
  updateSplitUiState();
  updateKeyBadge();
  updateSubtitleToggleState();

  if (!settings.apiKey) {
    els.apiDetails.open = true;
  }

  const res = await chrome.runtime.sendMessage({ type: MSG.GET_STATE });
  if (res?.state) {
    renderState(res.state);
  }

  els.toggleBtn.addEventListener('click', handleToggleClick);

  els.sourceLanguageSelect.addEventListener('change', async () => {
    await saveSettings({ sourceLanguage: els.sourceLanguageSelect.value });
  });

  els.languageSelect.addEventListener('change', async () => {
    await saveSettings({ targetLanguage: els.languageSelect.value });
  });

  els.voiceSelect.addEventListener('change', async () => {
    await saveSettings({ voiceName: els.voiceSelect.value });
  });

  els.contextHintInput.addEventListener('input', async () => {
    await saveSettings({ contextHint: els.contextHintInput.value });
  });

  els.splitBackground.addEventListener('change', () => {
    updateSplitUiState();
    pushLiveAudioSettings();
  });

  els.backgroundVolume.addEventListener('input', () => {
    updateVolumeLabels();
    pushLiveAudioSettings();
  });

  els.vocalSuppression.addEventListener('input', () => {
    updateVolumeLabels();
    pushLiveAudioSettings();
  });

  els.duckingDepth.addEventListener('input', () => {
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

  els.subtitleSizeSelect.addEventListener('change', () => {
    pushLiveAudioSettings();
  });

  els.subtitleOpacity.addEventListener('input', () => {
    updateVolumeLabels();
    pushLiveAudioSettings();
  });

  els.exportSrtBtn.addEventListener('click', () => exportTranscript('srt'));
  els.exportTxtBtn.addEventListener('click', () => exportTranscript('txt'));
  els.testConnBtn.addEventListener('click', handleTestConnection);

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
    } else if (
      message.type === MSG.OFFSCREEN_LEVEL &&
      (currentState.status === 'active' || currentState.status === 'reconnecting')
    ) {
      const pct = Math.min(100, Math.round((message.rms || 0) * 380));
      const dubPct = Math.min(100, Math.round((message.dubRms || 0) * 380));
      els.meterFill.style.width = `${pct}%`;
      els.dubMeterFill.style.width = `${dubPct}%`;
      els.debugLine.textContent = `Sent: ${message.chunksSent ?? 0} · Recv: ${message.audioChunksReceived ?? 0} · ${message.audioState ?? ''}`;
    }
  });
}

document.addEventListener('DOMContentLoaded', init);
