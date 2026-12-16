// Pull the signed-in player's latest save from the server before the app reads it.
import * as P from './profiles.js';

if (P.active()) await P.pull(4000);
await import('./app.js');
