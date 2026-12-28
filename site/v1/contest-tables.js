// @ts-check
// v1 CONTEST CALLSIGN TABLES BOOTSTRAP: re-mounts the shared header and
// footer, and nothing else. The list is written into the page at deploy (see
// contest-tables-sections.js) and is not touched here.

import { renderSiteBar, renderFooter, mountInto } from './shell.js';

if (typeof document !== 'undefined' && document.querySelector('main[data-page="contest-tables"]') !== null) {
  mountInto('sitebar', renderSiteBar('files'));
  mountInto('sitefooter', renderFooter());
}
