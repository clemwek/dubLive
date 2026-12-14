import { MSG } from '../shared/constants.js';

const GEMINI_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const INPUT_SAMPLE_RATE = 16000;
const DEFAULT_OUTPUT_SAMPLE_RATE = 24000;

// Manual segment chunking thresholds (each chunk is 100ms)
const SPEECH_RMS_THRESHOLD = 0.004;
const PAUSE_RMS_THRESHOLD = 0.008;
const MIN_CHUNKS_FOR_PAUSE_END = 12; // 1.2s before ending on a brief dip
const PAUSE_CHUNKS_TO_END = 3; // 300ms dip ends segment
const MAX_CHUNKS_PER_SEGMENT = 40; // 4.0s max continuous segment before forcing translation

const MAX_LOOKAHEAD_DELAY_SEC = 10.0;
const DUCKED_BG_GAIN = 0.45;
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_BACKOFF_MS = [1000, 2000, 4000, 8000, 15000];

let mediaStream = null;
let audioCtx = null;
let workletNode = null;
let originalGain = null;
let bgVolumeGain = null;
let bgDuckGain = null;
let midVocalBleedGain = null;
let bgSyncGate = null;
let bgDelayNode = null;
let dubbedGain = null;
let ws = null;

let lastSessionConfig = null;
let reconnectTimer = null;
let reconnectAttempts = 0;

let isSetupComplete = false;
let isStopping = false;
let nextPlayTime = 0;
const activeSources = new Set();

let currentTranslatedText = '';
let currentOriginalText = '';
let lastLevelSentAt = 0;
let lastDubRms = 0;

// Segment, sync & telemetry state
let inActivity = false;
let segmentChunks = 0;
let quietChunks = 0;
let chunksSent = 0;
let audioChunksReceived = 0;
let turnHasAudio = false;

let lipSyncActive = true;
let splitBackgroundActive = true;
let currentBgVolume = 65;
let currentVocalSuppression = 85;
let currentDuckingDepth = 55;
let currentOrigVolume = 0;
let firstSpeechAtMs = null;
let bgDelayLocked = false;

function buildSystemInstruction(targetLanguage, sourceLanguage = 'Auto-detect', contextHint = '') {
  const lines = [
    `You are a real-time simultaneous video dubbing interpreter.`,
    sourceLanguage && sourceLanguage !== 'Auto-detect'
      ? `Listen to each incoming audio segment in ${sourceLanguage} and immediately speak the natural, accurate translation into ${targetLanguage}.`
      : `Listen to each incoming audio segment from a video and immediately speak the natural, accurate translation into ${targetLanguage}.`
  ];
  if (contextHint && contextHint.trim()) {
    lines.push(
      `Video topic / context: ${contextHint.trim()}. Use accurate terminology and appropriate tone for this domain.`
    );
  }
  lines.push(
    `Rules:`,
    `- Translate ALL speech you hear into ${targetLanguage}.`,
    `- NEVER answer questions, NEVER greet, NEVER explain, and NEVER add meta-commentary.`,
    `- Keep translations concise and match the speaker's tone and pacing.`,
    `- If an audio segment contains only silence or pure music with no speech, stay silent.`
  );
  return lines.join('\n');
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64ToInt16Array(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
}

function parseSampleRate(mimeType) {
  if (!mimeType) return DEFAULT_OUTPUT_SAMPLE_RATE;
  const match = /rate=(\d+)/i.exec(mimeType);
  return match ? Number(match[1]) : DEFAULT_OUTPUT_SAMPLE_RATE;
}

async function sendRuntimeMessage(payload) {
  try {
    await chrome.runtime.sendMessage(payload);
  } catch {
    // Service worker or popup may not be listening
  }
}

/**
 * Builds a stereo Mid/Side vocal-suppression graph:
 * - Side channel (L - R) keeps stereo music, room ambience, and SFX while cancelling center-panned dialogue.
 * - Mid channel (L + R) keeps sub-bass (< 180 Hz) and high shimmer (> 4.2 kHz), cutting out the speech band.
 */
function buildVocalRemovedBranch(ctx, sourceNode, destinationNode) {
  const splitter = ctx.createChannelSplitter(2);
  const merger = ctx.createChannelMerger(2);
  sourceNode.connect(splitter);

  // Side channel: S = (L - R) * 0.85, routed +S to Left and -S to Right to preserve stereo image
  const sidePosL = ctx.createGain();
  sidePosL.gain.value = 0.85;
  const sideNegR = ctx.createGain();
  sideNegR.gain.value = -0.85;
  const sideBus = ctx.createGain();
  sideBus.gain.value = 1.0;

  splitter.connect(sidePosL, 0);
  splitter.connect(sideNegR, 1);
  sidePosL.connect(sideBus);
  sideNegR.connect(sideBus);

  const sideInvertForRight = ctx.createGain();
  sideInvertForRight.gain.value = -1.0;
  sideBus.connect(merger, 0, 0);
  sideBus.connect(sideInvertForRight);
  sideInvertForRight.connect(merger, 0, 1);

  // Mid channel: M = (L + R) * 0.5, keeping bass (< 180 Hz) and air (> 4200 Hz) outside vocal formants
  const midL = ctx.createGain();
  midL.gain.value = 0.5;
  const midR = ctx.createGain();
  midR.gain.value = 0.5;
  const midBus = ctx.createGain();
  midBus.gain.value = 1.0;

  splitter.connect(midL, 0);
  splitter.connect(midR, 1);
  midL.connect(midBus);
  midR.connect(midBus);

  const bassFilter = ctx.createBiquadFilter();
  bassFilter.type = 'lowpass';
  bassFilter.frequency.value = 180;
  bassFilter.Q.value = 0.7;
  const bassGain = ctx.createGain();
  bassGain.gain.value = 0.8;

  midBus.connect(bassFilter);
  bassFilter.connect(bassGain);
  bassGain.connect(merger, 0, 0);
  bassGain.connect(merger, 0, 1);

  const airFilter = ctx.createBiquadFilter();
  airFilter.type = 'highpass';
  airFilter.frequency.value = 4200;
  airFilter.Q.value = 0.7;
  const airGain = ctx.createGain();
  airGain.gain.value = 0.6;

  midBus.connect(airFilter);
  airFilter.connect(airGain);
  airGain.connect(merger, 0, 0);
  airGain.connect(merger, 0, 1);

  // Controllable center-vocal bleed (0 at 100% suppression, 1.0 at 0% suppression)
  const vocalBandFilter = ctx.createBiquadFilter();
  vocalBandFilter.type = 'bandpass';
  vocalBandFilter.frequency.value = 1200;
  vocalBandFilter.Q.value = 0.5;
  midVocalBleedGain = ctx.createGain();
  midVocalBleedGain.gain.value = Math.pow(1 - currentVocalSuppression / 100, 1.5);

  midBus.connect(vocalBandFilter);
  vocalBandFilter.connect(midVocalBleedGain);
  midVocalBleedGain.connect(merger, 0, 0);
  midVocalBleedGain.connect(merger, 0, 1);

  merger.connect(destinationNode);
}

function applyMixGains() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;

  if (bgVolumeGain) {
    const targetBg = splitBackgroundActive
      ? Math.max(0, Math.min(1, currentBgVolume / 100))
      : 0;
    bgVolumeGain.gain.setTargetAtTime(targetBg, now, 0.04);
  }

  if (originalGain) {
    const targetOrig = splitBackgroundActive
      ? 0
      : Math.max(0, Math.min(1, currentOrigVolume / 100));
    originalGain.gain.setTargetAtTime(targetOrig, now, 0.04);
  }

  if (midVocalBleedGain) {
    const clamped = Math.max(0, Math.min(100, currentVocalSuppression));
    const bleed = Math.pow(1 - clamped / 100, 1.5);
    midVocalBleedGain.gain.setTargetAtTime(bleed, now, 0.04);
  }
}

function updateDucking(isDubbingNow) {
  if (!bgDuckGain || !audioCtx) return;
  const duckedLevel = Math.max(0.05, 1 - Math.max(0, Math.min(90, currentDuckingDepth)) / 100);
  const target = isDubbingNow ? duckedLevel : 1.0;
  const timeConstant = isDubbingNow ? 0.08 : 0.35;
  bgDuckGain.gain.setTargetAtTime(target, audioCtx.currentTime, timeConstant);
}

function lockBackgroundDelayIfNeeded() {
  if (!audioCtx || !bgDelayNode || !bgSyncGate || bgDelayLocked) return;
  bgDelayLocked = true;

  const now = audioCtx.currentTime;
  if (lipSyncActive && firstSpeechAtMs !== null) {
    const elapsedSec = (performance.now() - firstSpeechAtMs) / 1000;
    const clampedDelay = Math.max(0, Math.min(MAX_LOOKAHEAD_DELAY_SEC - 0.2, elapsedSec));
    bgDelayNode.delayTime.setValueAtTime(clampedDelay, now);
  } else {
    bgDelayNode.delayTime.setValueAtTime(0, now);
  }
  bgSyncGate.gain.setTargetAtTime(1.0, now, 0.06);
}

function stopScheduledPlayback() {
  for (const source of activeSources) {
    try {
      source.stop();
    } catch {
      // Ignore already-stopped nodes
    }
  }
  activeSources.clear();
  lastDubRms = 0;
  updateDucking(false);
  if (audioCtx) {
    nextPlayTime = audioCtx.currentTime;
  }
}

async function schedulePcmPlayback(base64Pcm, mimeType) {
  if (!audioCtx || !dubbedGain || isStopping) return;

  if (audioCtx.state === 'suspended') {
    try {
      await audioCtx.resume();
    } catch {
      return;
    }
  }

  const pcm16 = base64ToInt16Array(base64Pcm);
  if (pcm16.length === 0) return;

  audioChunksReceived += 1;
  if (!turnHasAudio) {
    turnHasAudio = true;
    lockBackgroundDelayIfNeeded();
    sendRuntimeMessage({ type: MSG.OFFSCREEN_DUB_START });
  }

  const sampleRate = parseSampleRate(mimeType);
  const float32 = new Float32Array(pcm16.length);
  let sumSq = 0;
  for (let i = 0; i < pcm16.length; i++) {
    const s = pcm16[i] / 32768;
    float32[i] = s;
    sumSq += s * s;
  }
  lastDubRms = Math.sqrt(sumSq / pcm16.length);

  const audioBuffer = audioCtx.createBuffer(1, float32.length, sampleRate);
  audioBuffer.getChannelData(0).set(float32);

  const source = audioCtx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(dubbedGain);

  const now = audioCtx.currentTime;
  const queuedAhead = Math.max(0, nextPlayTime - now);
  // Gently speed up dubbed speech if queue builds up so translation stays in sync
  const playbackRate = queuedAhead > 3.5 ? 1.08 : queuedAhead > 2.0 ? 1.04 : 1.0;
  source.playbackRate.value = playbackRate;

  if (nextPlayTime < now + 0.015) {
    nextPlayTime = now + 0.03;
  } else if (nextPlayTime - now > 8.0) {
    nextPlayTime = now + 0.05;
  }

  source.start(nextPlayTime);
  nextPlayTime += audioBuffer.duration / playbackRate;

  activeSources.add(source);
  updateDucking(true);

  source.onended = () => {
    activeSources.delete(source);
    if (activeSources.size === 0) {
      lastDubRms = 0;
      updateDucking(false);
    }
  };
}

function handleServerMessage(data) {
  if (data.setupComplete) {
    isSetupComplete = true;
    sendRuntimeMessage({ type: MSG.OFFSCREEN_STATUS, status: 'active' });
    return;
  }

  const sc = data.serverContent;
  if (!sc) return;

  // Incoming dubbed audio parts
  const parts = sc.modelTurn?.parts;
  if (Array.isArray(parts)) {
    for (const part of parts) {
      const inlineData = part.inlineData;
      if (
        inlineData?.data &&
        (!inlineData.mimeType || inlineData.mimeType.startsWith('audio/'))
      ) {
        schedulePcmPlayback(inlineData.data, inlineData.mimeType);
      }
    }
  }

  // Live translated output transcription for subtitles
  if (sc.outputTranscription?.text) {
    currentTranslatedText += sc.outputTranscription.text;
    sendRuntimeMessage({
      type: MSG.OFFSCREEN_SUBTITLE,
      translated: currentTranslatedText.trim(),
      original: currentOriginalText.trim(),
      isFinal: false
    });
  }

  // Optional input transcription
  if (sc.inputTranscription?.text) {
    currentOriginalText += sc.inputTranscription.text;
    sendRuntimeMessage({
      type: MSG.OFFSCREEN_SUBTITLE,
      translated: currentTranslatedText.trim(),
      original: currentOriginalText.trim(),
      isFinal: false
    });
  }

  if (sc.turnComplete) {
    if (currentTranslatedText.trim() || currentOriginalText.trim()) {
      sendRuntimeMessage({
        type: MSG.OFFSCREEN_SUBTITLE,
        translated: currentTranslatedText.trim(),
        original: currentOriginalText.trim(),
        isFinal: true
      });
    }
    currentTranslatedText = '';
    currentOriginalText = '';
    turnHasAudio = false;
  }
}

async function cleanup() {
  isStopping = true;
  isSetupComplete = false;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  reconnectAttempts = 0;
  lastSessionConfig = null;
  currentTranslatedText = '';
  currentOriginalText = '';
  lastDubRms = 0;
  inActivity = false;
  segmentChunks = 0;
  quietChunks = 0;
  chunksSent = 0;
  audioChunksReceived = 0;
  turnHasAudio = false;
  firstSpeechAtMs = null;
  bgDelayLocked = false;

  stopScheduledPlayback();

  if (ws) {
    try {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, 'Stopped by user');
      }
    } catch {
      // Ignore close errors
    }
    ws = null;
  }

  if (workletNode) {
    try {
      workletNode.port.onmessage = null;
      workletNode.disconnect();
    } catch {
      // Ignore
    }
    workletNode = null;
  }

  if (audioCtx) {
    try {
      await audioCtx.close();
    } catch {
      // Ignore
    }
    audioCtx = null;
  }

  originalGain = null;
  bgVolumeGain = null;
  bgDuckGain = null;
  midVocalBleedGain = null;
  bgSyncGate = null;
  bgDelayNode = null;
  dubbedGain = null;

  if (mediaStream) {
    for (const track of mediaStream.getTracks()) {
      track.stop();
    }
    mediaStream = null;
  }

  isStopping = false;
}

function scheduleReconnect(reason) {
  if (isStopping || !lastSessionConfig) return;

  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    sendRuntimeMessage({
      type: MSG.OFFSCREEN_ERROR,
      error: `Gemini Live disconnected after ${MAX_RECONNECT_ATTEMPTS} reconnect attempts (${reason}).`
    });
    cleanup();
    return;
  }

  const delayMs = RECONNECT_BACKOFF_MS[reconnectAttempts] ?? 15000;
  reconnectAttempts += 1;
  isSetupComplete = false;
  inActivity = false;
  segmentChunks = 0;
  quietChunks = 0;
  turnHasAudio = false;

  sendRuntimeMessage({
    type: MSG.OFFSCREEN_STATUS,
    status: 'reconnecting',
    attempt: reconnectAttempts
  });

  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    if (isStopping || !lastSessionConfig) return;
    try {
      await openGeminiWebSocket(lastSessionConfig);
      reconnectAttempts = 0;
      sendRuntimeMessage({ type: MSG.OFFSCREEN_STATUS, status: 'active' });
    } catch (err) {
      scheduleReconnect(err?.message || 'Reconnect failed');
    }
  }, delayMs);
}

async function openGeminiWebSocket({
  apiKey,
  sourceLanguage,
  targetLanguage,
  contextHint,
  voiceName,
  model
}) {
  if (ws) {
    try {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, 'Reconnecting');
      }
    } catch {
      // Ignore
    }
    ws = null;
  }

  const normalizedModel = model.startsWith('models/') ? model : `models/${model}`;
  const wsUrl = `${GEMINI_WS_BASE}?key=${encodeURIComponent(apiKey)}`;

  await new Promise((resolve, reject) => {
    let settled = false;
    const socket = new WebSocket(wsUrl);
    ws = socket;

    const timeoutId = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          socket.close();
        } catch {
          // Ignore
        }
        reject(new Error('Connection to Gemini Live timed out. Check your network and API key.'));
      }
    }, 15000);

    socket.onopen = () => {
      const setupPayload = {
        setup: {
          model: normalizedModel,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: voiceName || 'Puck'
                }
              }
            }
          },
          systemInstruction: {
            parts: [{ text: buildSystemInstruction(targetLanguage, sourceLanguage, contextHint) }]
          },
          realtimeInputConfig: {
            activityHandling: 'NO_INTERRUPTION',
            automaticActivityDetection: {
              disabled: true
            }
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {}
        }
      };

      socket.send(JSON.stringify(setupPayload));
    };

    socket.onmessage = async (event) => {
      try {
        const rawText = typeof event.data === 'string' ? event.data : await event.data.text();
        const parsed = JSON.parse(rawText);

        if (parsed.setupComplete && !settled) {
          settled = true;
          clearTimeout(timeoutId);
          resolve();
        }

        handleServerMessage(parsed);
      } catch (err) {
        console.error('[Live Video Dubber] Failed to parse server message:', err);
      }
    };

    socket.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timeoutId);
        reject(new Error('WebSocket error connecting to Gemini Live API.'));
      }
    };

    socket.onclose = (event) => {
      clearTimeout(timeoutId);
      const reason = event.reason || `Code ${event.code}`;
      if (!settled) {
        settled = true;
        reject(
          new Error(
            `Gemini Live closed before setup completed (${reason}). Check API key and model name.`
          )
        );
        return;
      }

      if (!isStopping && ws === socket) {
        scheduleReconnect(reason);
      }
    };
  });
}

async function startSession(config) {
  await cleanup();
  isStopping = false;

  const {
    streamId,
    apiKey,
    sourceLanguage = 'Auto-detect',
    targetLanguage,
    contextHint = '',
    voiceName,
    model,
    splitBackground = true,
    backgroundVolume = 65,
    vocalSuppression = 85,
    duckingDepth = 55,
    originalVolume = 0,
    dubbedVolume = 100,
    lipSyncEnabled = true
  } = config;

  lipSyncActive = Boolean(lipSyncEnabled);
  splitBackgroundActive = Boolean(splitBackground);
  currentBgVolume = backgroundVolume;
  currentVocalSuppression = vocalSuppression;
  currentDuckingDepth = duckingDepth;
  currentOrigVolume = originalVolume;

  // 1. Capture the tab's audio stream (Chrome automatically mutes the tab's native audio output)
  mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: streamId
      }
    },
    video: false
  });

  // 2. Single AudioContext at native system sample rate (matches tabCapture reliably)
  audioCtx = new AudioContext();
  await audioCtx.resume();
  nextPlayTime = audioCtx.currentTime;

  dubbedGain = audioCtx.createGain();
  dubbedGain.gain.value = Math.max(0, Math.min(2, dubbedVolume / 100));
  dubbedGain.connect(audioCtx.destination);

  const tabSource = audioCtx.createMediaStreamSource(mediaStream);

  // Shared delay + sync gate for tab background / original audio so it stays aligned with delayed video
  bgDelayNode = audioCtx.createDelay(MAX_LOOKAHEAD_DELAY_SEC);
  bgDelayNode.delayTime.value = 0;

  bgSyncGate = audioCtx.createGain();
  // When lip-sync is enabled, hold background audio muted until the delayed video begins playing
  bgSyncGate.gain.value = lipSyncActive ? 0 : 1;

  bgDelayNode.connect(bgSyncGate);
  bgSyncGate.connect(audioCtx.destination);

  // Branch A1: Vocal-removed Background Sound stem with auto-ducking
  bgVolumeGain = audioCtx.createGain();
  bgDuckGain = audioCtx.createGain();
  bgDuckGain.gain.value = 1.0;

  buildVocalRemovedBranch(audioCtx, tabSource, bgDuckGain);
  bgDuckGain.connect(bgVolumeGain);
  bgVolumeGain.connect(bgDelayNode);

  // Branch A2: Raw original tab audio (used when Split Background & Vocals is OFF)
  originalGain = audioCtx.createGain();
  tabSource.connect(originalGain);
  originalGain.connect(bgDelayNode);

  applyMixGains();

  // Branch B: AudioWorklet dynamically resamples from native sampleRate -> 16 kHz PCM16
  await audioCtx.audioWorklet.addModule(chrome.runtime.getURL('offscreen/pcm-processor.js'));
  workletNode = new AudioWorkletNode(audioCtx, 'pcm-capture-processor');

  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;
  tabSource.connect(workletNode);
  workletNode.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  // 3. Open Gemini Live WebSocket (with auto-reconnect support)
  lastSessionConfig = { apiKey, sourceLanguage, targetLanguage, contextHint, voiceName, model };
  reconnectAttempts = 0;
  await openGeminiWebSocket(lastSessionConfig);

  // 4. Stream 16 kHz PCM16 chunks in explicit activityStart -> audio -> activityEnd segments
  workletNode.port.onmessage = (event) => {
    if (!ws || ws.readyState !== WebSocket.OPEN || !isSetupComplete || isStopping) {
      return;
    }

    const { pcm, rms } = event.data;

    // Start a segment as soon as tab audio rises above silence
    if (!inActivity && rms >= SPEECH_RMS_THRESHOLD) {
      inActivity = true;
      segmentChunks = 0;
      quietChunks = 0;
      if (firstSpeechAtMs === null) {
        firstSpeechAtMs = performance.now();
      }
      sendRuntimeMessage({ type: MSG.OFFSCREEN_SPEECH_START });
      ws.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
    }

    if (inActivity) {
      const base64 = arrayBufferToBase64(pcm);
      ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: `audio/pcm;rate=${INPUT_SAMPLE_RATE}`,
              data: base64
            }
          }
        })
      );
      chunksSent += 1;
      segmentChunks += 1;

      if (rms < PAUSE_RMS_THRESHOLD) {
        quietChunks += 1;
      } else {
        quietChunks = 0;
      }

      const endedByPause =
        segmentChunks >= MIN_CHUNKS_FOR_PAUSE_END && quietChunks >= PAUSE_CHUNKS_TO_END;
      const endedByMaxLength = segmentChunks >= MAX_CHUNKS_PER_SEGMENT;

      if (endedByPause || endedByMaxLength) {
        ws.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
        inActivity = false;
        segmentChunks = 0;
        quietChunks = 0;
      }
    }

    const now = performance.now();
    if (now - lastLevelSentAt > 200) {
      lastLevelSentAt = now;
      sendRuntimeMessage({
        type: MSG.OFFSCREEN_LEVEL,
        rms,
        dubRms: lastDubRms,
        chunksSent,
        audioChunksReceived,
        audioState: audioCtx ? `${audioCtx.state} · ${Math.round(audioCtx.sampleRate / 1000)}kHz` : 'none'
      });
    }
  };
}

function updateAudioSettings({
  splitBackground,
  backgroundVolume,
  vocalSuppression,
  duckingDepth,
  originalVolume,
  dubbedVolume,
  lipSyncEnabled
}) {
  if (typeof splitBackground === 'boolean') {
    splitBackgroundActive = splitBackground;
  }
  if (typeof backgroundVolume === 'number') {
    currentBgVolume = backgroundVolume;
  }
  if (typeof vocalSuppression === 'number') {
    currentVocalSuppression = vocalSuppression;
  }
  if (typeof duckingDepth === 'number') {
    currentDuckingDepth = duckingDepth;
    updateDucking(activeSources.size > 0);
  }
  if (typeof originalVolume === 'number') {
    currentOrigVolume = originalVolume;
  }
  if (typeof lipSyncEnabled === 'boolean') {
    lipSyncActive = lipSyncEnabled;
    if (!lipSyncActive && bgDelayNode && bgSyncGate && audioCtx) {
      bgDelayNode.delayTime.setValueAtTime(0, audioCtx.currentTime);
      bgSyncGate.gain.setTargetAtTime(1.0, audioCtx.currentTime, 0.04);
      bgDelayLocked = true;
    }
  }

  applyMixGains();

  if (dubbedGain && audioCtx && typeof dubbedVolume === 'number') {
    const val = Math.max(0, Math.min(2, dubbedVolume / 100));
    dubbedGain.gain.setTargetAtTime(val, audioCtx.currentTime, 0.03);
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === MSG.OFFSCREEN_START) {
    (async () => {
      try {
        await startSession(message.config);
        sendResponse({ ok: true });
      } catch (err) {
        await cleanup();
        sendResponse({ ok: false, error: err.message || 'Failed to start audio capture.' });
      }
    })();
    return true;
  }

  if (message.type === MSG.OFFSCREEN_STOP) {
    (async () => {
      await cleanup();
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message.type === MSG.OFFSCREEN_UPDATE_AUDIO) {
    updateAudioSettings(message);
    sendResponse({ ok: true });
  }
});
