// Type declarations for globals available inside the CRT and ASCII chart
// webviews. Used by `npm run typecheck` only; not loaded at runtime.

/** Provided by VS Code inside every webview. */
declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};

interface Window {
  /** Safari / older WebKit name for AudioContext. */
  webkitAudioContext?: typeof AudioContext;
  /** Runtime bridge exposed by runtime.js for transpiled programs. */
  runtime?: Record<string, unknown>;
}

interface File {
  /** Absolute path, set by Electron for files dropped into a webview. */
  readonly path?: string;
}

/** The screen of the program, from qbScreen.js. */
declare var QBasicScreen: { createQbScreen: typeof import('./qbScreen').createQbScreen };

interface HTMLAudioElement {
  /** Samples of _SNDNEW that the program writes. */
  qbSamples?: { bytes: Uint8Array; channels: number; size: number; rate: number; isStale: boolean };
  qbLimit?: (() => void) | null;
  qbPanner?: StereoPannerNode;
  qbGain?: GainNode;
}
