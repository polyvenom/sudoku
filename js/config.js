// Live site: /sudoku/   Dev site: /sudoku/dev/  (same files; behaviour picked from the address)
export const DEV = location.pathname.includes('/dev/');
export const APP_VERSION = 'v17'; // keep in step with VERSION in sw.js
// Separate local storage and a separate save server for dev, so testing never touches real saves.
export const PREFIX = DEV ? 'sdkdev' : 'sdk';
const SERVER = 'https://desktop-cpe2b4h.tail3068ce.ts.net';
// Can be overridden for testing with localStorage '<PREFIX>.api'.
export const API_BASE = localStorage.getItem(`${PREFIX}.api`) || (DEV ? `${SERVER}:8443` : SERVER);
