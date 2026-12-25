// @ts-check
// v1 RAW-DATA PAGE BOOTSTRAP (issue #921): the page's body is hand-authored and
// fully readable with JavaScript off; this script only re-mounts the shared
// chrome from the copy registry so the header and footer stay in
// step with the rest of the v1 shell. The page is a journey in the nav, so the
// re-mounted nav marks it as the current page, as the served HTML already does.

import { renderSiteBar, renderFooter, mountInto } from './shell.js';

if (typeof document !== 'undefined' && document.querySelector('main[data-page="raw-data"]') !== null) {
  mountInto('sitebar', renderSiteBar('raw'));
  mountInto('sitefooter', renderFooter());
}
