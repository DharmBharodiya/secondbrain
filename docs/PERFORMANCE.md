# Performance measurements

Baseline recorded before implementation on 2026-12-09, outer HEAD 3b7a44d / frontend HEAD 24e63bb. Node v22.13.1; Vite 8.3.8. No live server or real database was used.

## Method

Run `npm.cmd run build -- --manifest` in frontend. Sizes below are exact bytes; gzip uses Node zlib defaults, so its estimates may differ slightly from Vite?s rounded display. Route initial JS means the entry plus its static dependency closure and the requested route; unopened panels and other routes are excluded after splitting. This is an artifact analysis, not a measured browser waterfall or LCP benchmark. Baseline routes are eager, so landing and dashboard load the same JS.

## Before: production JS/CSS chunks

| Chunk | Raw bytes | Gzip bytes |
| --- | ---: | ---: |
| index-BvTJg9Sv.css | 43819 | 8404 |
| index-Cbt-83Q2.js | 635027 | 194029 |

Initial landing and dashboard JS: 635027 raw / 194029 gzip bytes each. The build reports the native-config-loader and >500 kB chunk warnings.

## Before: imported/referenced media

This inventory uses TypeScript?s import scanner (comments excluded), CSS font URLs, the HTML favicon, and emitted fontsource subsets. Public font files are CSS references, not JS imports. Fontsource subsets are listed separately because they are emitted by the CSS import. No video is actively imported. Not all declared fonts or offscreen images are necessarily fetched by a browser.

| Asset | Bytes | Import/reference evidence |
| --- | ---: | --- |
| frontend/src/assets/images/white-logo.PNG | 348328 | frontend/src/components/ContentForm.tsx, frontend/src/components/Dashboard/Sidebar.tsx, frontend/src/components/EditContent.tsx, frontend/src/components/Hero.tsx, frontend/src/components/MobileSidebar.tsx, frontend/src/components/Navbar.tsx, frontend/src/components/Navbar2.tsx |
| frontend/src/assets/images/black-logo.PNG | 335772 | frontend/src/components/Dashboard/Sidebar.tsx, frontend/src/components/MobileSidebar.tsx, frontend/src/components/Navbar.tsx, frontend/src/components/Navbar2.tsx |
| frontend/src/assets/images/footerImage.png | 1257390 | frontend/src/components/Footer.tsx |
| frontend/src/assets/images/darkfooter.png | 1352969 | frontend/src/components/Footer.tsx |
| frontend/src/assets/images/solar2.jpg | 7868049 | frontend/src/components/Hero.tsx |
| frontend/src/assets/images/solardark1.jpg | 13138988 | frontend/src/components/Hero.tsx |
| frontend/src/assets/images/orange-1.jpeg | 114762 | frontend/src/components/HeroCardMaster.tsx, frontend/src/pages/LoginPage.tsx |
| frontend/src/assets/images/orange-2.jpeg | 80060 | frontend/src/components/HeroCardMaster.tsx |
| frontend/src/assets/images/orange-3.jpeg | 122004 | frontend/src/components/HeroCardMaster.tsx, frontend/src/pages/SignupPage.tsx |
| frontend/src/assets/images/orange-4.jpeg | 121041 | frontend/src/components/HeroCardMaster.tsx |
| frontend/src/assets/images/quotes.png | 45764 | frontend/src/features/content/providers/views/QuotePreview.tsx |
| frontend/src/assets/images/quotes-2.png | 28726 | frontend/src/features/content/providers/views/QuotePreview.tsx |
| frontend/public/fonts/AppleGaramond.ttf | 47476 | frontend/src/index.css |
| frontend/public/fonts/AppleGaramond-Light.ttf | 47824 | frontend/src/index.css |
| frontend/public/fonts/AppleGaramond-Italic.ttf | 46560 | frontend/src/index.css |
| frontend/public/fonts/AppleGaramond-LightItalic.ttf | 46068 | frontend/src/index.css |
| frontend/public/fonts/AppleGaramond-Bold.ttf | 47264 | frontend/src/index.css |
| frontend/public/fonts/AppleGaramond-BoldItalic.ttf | 45724 | frontend/src/index.css |
| frontend/public/fonts/Advercase-Regular.ttf | 90880 | frontend/src/index.css |
| frontend/public/fonts/Advercase-Bold.ttf | 89816 | frontend/src/index.css |
| frontend/src/assets/images/orange-logo.PNG | 348032 | frontend/index.html (favicon) |
| frontend/dist/assets/inter-cyrillic-ext-wght-normal-BOeWTOD4.woff2 | 25960 | src/index.css ? @fontsource-variable/inter |
| frontend/dist/assets/inter-cyrillic-wght-normal-DqGufNeO.woff2 | 18748 | src/index.css ? @fontsource-variable/inter |
| frontend/dist/assets/inter-greek-ext-wght-normal-DlzME5K_.woff2 | 11232 | src/index.css ? @fontsource-variable/inter |
| frontend/dist/assets/inter-greek-wght-normal-CkhJZR-_.woff2 | 18996 | src/index.css ? @fontsource-variable/inter |
| frontend/dist/assets/inter-latin-ext-wght-normal-DO1Apj_S.woff2 | 85068 | src/index.css ? @fontsource-variable/inter |
| frontend/dist/assets/inter-latin-wght-normal-Dx4kXJAl.woff2 | 48256 | src/index.css ? @fontsource-variable/inter |
| frontend/dist/assets/inter-vietnamese-wght-normal-CBcvBZtf.woff2 | 10252 | src/index.css ? @fontsource-variable/inter |

## Before: theme backgrounds

| Theme | Hero source | Hero bytes | Footer bytes |
| --- | --- | ---: | ---: |
| Light | solar2.jpg | 7868049 | 1257390 |
| Dark | solardark1.jpg | 13138988 | 1352969 |

The selected background is rendered for the active theme, but both original URLs are eagerly imported into the single JS bundle and both originals are emitted.

## After

Pending implementation and final build measurement.

## Responsive image generation (item 1)

Run `node scripts/optimize-images.mjs` from the outer repository. Sharp is a frontend devDependency; generated assets are committed so CI does not recompress them. Hero/footer/marketing photos have 1280px and 1920px AVIF/WebP variants; logos use 32/64/96px and decorative quotation marks use 64/128px. Original pixels are retained under frontend/design-source/images, outside src and public. The picture fallback is WebP. Both theme variants ship as static assets, but the DOM contains only the active theme and uses no static image imports. Hero crop remains cover/bottom; footer remains cover/top.

| Image | Width | AVIF bytes | WebP bytes |
| --- | ---: | ---: | ---: |
| solar2 | 1280 | 25617 | 30348 |
| solar2 | 1920 | 52118 | 65934 |
| solardark1 | 1280 | 52489 | 82524 |
| solardark1 | 1920 | 94710 | 148616 |
| footerImage | 1280 | 35447 | 52548 |
| footerImage | 1920 | 56385 | 84592 |
| darkfooter | 1280 | 39454 | 60688 |
| darkfooter | 1920 | 62090 | 97644 |
| orange-1 | 1280 | 55963 | 66528 |
| orange-1 | 1920 | 93359 | 116440 |
| orange-2 | 1280 | 20378 | 32648 |
| orange-2 | 1920 | 32566 | 55534 |
| orange-3 | 1280 | 41059 | 40410 |
| orange-3 | 1920 | 69673 | 76116 |
| orange-4 | 1280 | 89586 | 110844 |
| orange-4 | 1920 | 141599 | 188714 |
| black-logo | 32 | 795 | 732 |
| black-logo | 64 | 1066 | 1734 |
| black-logo | 96 | 1402 | 2744 |
| white-logo | 32 | 1177 | 972 |
| white-logo | 64 | 1545 | 2494 |
| white-logo | 96 | 2281 | 4256 |
| orange-logo | 32 | 1225 | 1234 |
| orange-logo | 64 | 2018 | 2988 |
| orange-logo | 96 | 3326 | 5034 |
| quotes | 64 | 767 | 784 |
| quotes | 128 | 1080 | 1642 |
| quotes-2 | 64 | 732 | 774 |
| quotes-2 | 128 | 1068 | 1670 |

Both hero formats at 1920px are below 400,000 bytes for each theme. Image dimensions are reserved; the hero is eager/high priority, and other responsive images default to lazy/async.
