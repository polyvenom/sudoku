// Address of the save server (Tailscale Funnel on the home server).
// Can be overridden for testing with localStorage 'sdk.api'.
export const APP_VERSION = 'v7'; // keep in step with VERSION in sw.js
export const API_BASE = localStorage.getItem('sdk.api') || 'https://desktop-cpe2b4h.tail3068ce.ts.net';
