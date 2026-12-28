// @ts-check
// v1 WITHHELD SUFFIXES BOOTSTRAP: re-mounts the shared header and footer, and
// nothing else. The lists are written into the page at deploy (see
// withheld-suffixes-sections.js) and are not touched here.

import { renderSiteBar, renderFooter, mountInto } from './shell.js';

if (typeof document !== 'undefined' && document.querySelector('main[data-page="withheld-suffixes"]') !== null) {
  mountInto('sitebar', renderSiteBar('files'));
  mountInto('sitefooter', renderFooter());
}
