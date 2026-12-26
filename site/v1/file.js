// @ts-check
// v1 RELEASE PAGE BOOTSTRAP: re-mounts the shared header and footer, and
// nothing else. The page's content is written into it at deploy (see
// file-sections.js) and is not touched here.

import { renderSiteBar, renderFooter, mountInto } from './shell.js';

if (typeof document !== 'undefined' && document.querySelector('main[data-page="file"]') !== null) {
  mountInto('sitebar', renderSiteBar('files'));
  mountInto('sitefooter', renderFooter());
}
