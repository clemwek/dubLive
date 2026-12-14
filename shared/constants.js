export const DEFAULT_SETTINGS = {
  apiKey: '',
  sourceLanguage: 'Auto-detect',
  targetLanguage: 'English',
  contextHint: '',
  voiceName: 'Puck',
  model: 'gemini-2.5-flash-native-audio-preview-12-2025',
  splitBackground: true,
  backgroundVolume: 65,
  vocalSuppression: 85,
  duckingDepth: 55,
  originalVolume: 0,
  dubbedVolume: 100,
  subtitlesEnabled: true,
  showOriginalSubtitle: false,
  subtitleSize: 'medium',
  subtitleOpacity: 84,
  lipSyncEnabled: true
};

export const LANGUAGES = [
  'English',
  'Spanish',
  'French',
  'German',
  'Italian',
  'Portuguese',
  'Japanese',
  'Korean',
  'Mandarin Chinese',
  'Arabic',
  'Hindi',
  'Russian',
  'Dutch',
  'Polish',
  'Turkish',
  'Swedish',
  'Vietnamese',
  'Thai',
  'Indonesian',
  'Ukrainian'
];

export const VOICES = [
  { id: 'Puck', label: 'Puck (Upbeat)' },
  { id: 'Charon', label: 'Charon (Informative)' },
  { id: 'Kore', label: 'Kore (Firm)' },
  { id: 'Fenrir', label: 'Fenrir (Excitable)' },
  { id: 'Aoede', label: 'Aoede (Breezy)' },
  { id: 'Zephyr', label: 'Zephyr (Bright)' }
];

export const MODELS = [
  {
    id: 'gemini-2.5-flash-native-audio-preview-12-2025',
    label: 'Gemini 2.5 Flash Native Audio (Preview)'
  },
  {
    id: 'gemini-2.5-flash-native-audio-latest',
    label: 'Gemini 2.5 Flash Native Audio (Latest)'
  }
];

export const MSG = {
  // Popup -> Service Worker
  START_DUBBING: 'START_DUBBING',
  STOP_DUBBING: 'STOP_DUBBING',
  GET_STATE: 'GET_STATE',
  GET_TRANSCRIPT: 'GET_TRANSCRIPT',
  UPDATE_AUDIO_SETTINGS: 'UPDATE_AUDIO_SETTINGS',

  // Content Script -> Service Worker (mini-controller)
  MINI_TOGGLE_SUBTITLES: 'MINI_TOGGLE_SUBTITLES',
  MINI_STOP_DUBBING: 'MINI_STOP_DUBBING',

  // Service Worker -> Offscreen
  OFFSCREEN_START: 'OFFSCREEN_START',
  OFFSCREEN_STOP: 'OFFSCREEN_STOP',
  OFFSCREEN_UPDATE_AUDIO: 'OFFSCREEN_UPDATE_AUDIO',

  // Offscreen -> Service Worker
  OFFSCREEN_STATUS: 'OFFSCREEN_STATUS',
  OFFSCREEN_SUBTITLE: 'OFFSCREEN_SUBTITLE',
  OFFSCREEN_ERROR: 'OFFSCREEN_ERROR',
  OFFSCREEN_LEVEL: 'OFFSCREEN_LEVEL',
  OFFSCREEN_SPEECH_START: 'OFFSCREEN_SPEECH_START',
  OFFSCREEN_DUB_START: 'OFFSCREEN_DUB_START',

  // Service Worker -> Content Script
  SUBTITLE_UPDATE: 'SUBTITLE_UPDATE',
  SUBTITLE_CONFIG: 'SUBTITLE_CONFIG',
  SUBTITLE_CLEAR: 'SUBTITLE_CLEAR',
  SYNC_INIT: 'SYNC_INIT',
  SYNC_SPEECH_START: 'SYNC_SPEECH_START',
  SYNC_DUB_START: 'SYNC_DUB_START',
  SYNC_STOP: 'SYNC_STOP',

  // Service Worker -> Popup (broadcast)
  STATE_CHANGED: 'STATE_CHANGED'
};
