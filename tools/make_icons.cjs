/** Dessine les icônes de l'app : un pion entouré au crayon bleu. Usage : node tools/make_icons.cjs */
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');

const out = join(__dirname, '..', 'public');
/** Pion de Colin M. L. Burnett, comme sur le plateau. */
const pawn =
  'M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z';
/** Un cercle tracé à la main : il ne se referme pas tout à fait et dépasse un peu. */
const ring = 'M31.5 6.8C22 2.6 9.8 6.7 5.9 16.6 1.8 27.2 7.6 39 18.6 41.6 30 44.3 41 35.6 41.1 24.2 41.2 14 34.2 6.6 25.6 5.5';

const svg = ({ scale, round }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45">
<defs><clipPath id="c"><rect width="45" height="45" rx="${round}"/></clipPath></defs>
<g clip-path="url(#c)"><rect width="45" height="45" fill="#fff"/>
<g transform="translate(22.5 22.5) scale(${scale}) translate(-22.5 -22.5)">
<path fill="#111214" transform="translate(4.5 4.6) scale(.8)" d="${pawn}"/>
<path fill="none" stroke="#1f4fd1" stroke-width="3.2" stroke-linecap="round" d="${ring}"/>
</g></g></svg>`;

(async () => {
  writeFileSync(join(out, 'favicon.svg'), svg({ scale: 0.94, round: 9 }));
  const browser = await chromium.launch();
  for (const [name, size, opt] of [
    ['apple-touch-icon.png', 180, { scale: 0.78, round: 0 }],
    ['icon-192.png', 192, { scale: 0.86, round: 9 }],
    ['icon-512.png', 512, { scale: 0.86, round: 9 }],
    ['icon-maskable-512.png', 512, { scale: 0.66, round: 0 }],
  ]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg(opt)}`);
    await page.screenshot({ path: join(out, name), omitBackground: true });
    await page.close();
  }
  await browser.close();
})();
