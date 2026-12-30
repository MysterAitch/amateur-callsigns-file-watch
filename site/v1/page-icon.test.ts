// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';

// The picture in a browser's tab. A page that names none makes the browser ask
// for /favicon.ico, which this site cannot serve: it lives below its host's root.
// Test names follow Subject_Scenario_Outcome.

describe('The icon in the browser tab', { tags: ['ui'] }, () => {
  const pages = fs.readdirSync('site/v1').filter(file => file.endsWith('.html'));

  it('EveryPage_InABrowserTab_ShowsTheSameIcon', () => {
    const icons = pages.map(file => {
      const page = new DOMParser().parseFromString(fs.readFileSync(`site/v1/${file}`, 'utf8'), 'text/html');
      return [file, page.head.querySelector('link[rel="icon"]')?.getAttribute('href') ?? 'none'];
    });
    expect(icons.length).toBeGreaterThan(8);
    expect(icons).toEqual(pages.map(file => [file, 'icon.svg']));
  });

  it('Icon_WhenThePagesAreDeployed_IsServedBesideThem', () => {
    const picture = new DOMParser().parseFromString(fs.readFileSync('site/v1/icon.svg', 'utf8'), 'image/svg+xml');
    expect(picture.documentElement.nodeName).toBe('svg');
    expect(fs.readFileSync('.github/workflows/cicd.yaml', 'utf8')).toMatch(/run: cp site\/v1\/\*\.html .* && cp site\/v1\/icon\.svg _site\/\r?\n/);
  });
});
