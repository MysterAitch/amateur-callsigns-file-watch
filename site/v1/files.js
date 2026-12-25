// @ts-check
// v1 FILES PAGE BOOTSTRAP: re-mounts the shared header and footer, and nothing
// else. The list itself is written into the page at deploy (see
// files-sections.js) and is not touched here.

import { renderSiteBar, renderFooter, mountInto } from './shell.js';

if (typeof document !== 'undefined' && document.querySelector('main[data-page="files"]') !== null) {
  mountInto('sitebar', renderSiteBar('files'));
  mountInto('sitefooter', renderFooter());
}
