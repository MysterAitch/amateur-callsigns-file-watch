// @ts-check
// v1 GLOSSARY PAGE BOOTSTRAP: re-mounts the shared header and footer, and
// nothing else. The definitions are written into the page at deploy (see
// glossary-sections.js) and are not touched here.

import { renderSiteBar, renderFooter, mountInto } from './shell.js';

if (typeof document !== 'undefined' && document.querySelector('main[data-page="glossary"]') !== null) {
  mountInto('sitebar', renderSiteBar('glossary'));
  mountInto('sitefooter', renderFooter());
}
