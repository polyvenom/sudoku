// Address of the save server (Tailscale Funnel on the home server).
// Can be overridden for testing with localStorage 'sdk.api'.
export const API_BASE = localStorage.getItem('sdk.api') || 'https://desktop-cpe2b4h.tail3068ce.ts.net';
