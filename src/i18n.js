'use strict';

// One language per local extension host. Resolve messages when displayed so
// switching language never requires a window reload or a change to VS Code.
let current = 'en';
function setLanguage(value) { current = value === 'bg' ? 'bg' : 'en'; }
function language() { return current; }
function t(en, bg) { return current === 'bg' && bg != null ? bg : en; }

module.exports = { t, setLanguage, language };
