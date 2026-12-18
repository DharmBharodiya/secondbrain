# Performance measurements

Baseline recorded before implementation on 2026-12-09, outer HEAD 3b7a44d / frontend HEAD 24e63bb. Node v22.13.1; Vite 8.3.8. No live server or real database was used.

## Method

Run `npm.cmd run build -- --manifest` in frontend. Sizes below are exact bytes; gzip uses Node zlib defaults, so its estimates may differ slightly from Vite's rounded display. Route initial JS means the entry plus its static dependency closure and the requested route; unopened panels and other routes are excluded after splitting. This is an artifact analysis, not a measured browser waterfall or LCP benchmark. Baseline routes are eager, so landing and dashboard load the same JS.

## Before: production JS/CSS chunks

| Chunk | Raw bytes | Gzip bytes |
| --- | ---: | ---: |
| index-BvTJg9Sv.css | 43819 | 8404 |
| index-Cbt-83Q2.js | 635027 | 194029 |

Initial landing and dashboard JS: 635027 raw / 194029 gzip bytes each. The build reports the native-config-loader and >500 kB chunk warnings.

## Before: imported/referenced media

This inventory uses TypeScript's import scanner (comments excluded), CSS font URLs, the HTML favicon, and emitted fontsource subsets. Public font files are CSS references, not JS imports. Fontsource subsets are listed separately because they are emitted by the CSS import. No video is actively imported. Not all declared fonts or offscreen images are necessarily fetched by a browser.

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
| frontend/dist/assets/inter-cyrillic-ext-wght-normal-BOeWTOD4.woff2 | 25960 | src/index.css -> @fontsource-variable/inter |
| frontend/dist/assets/inter-cyrillic-wght-normal-DqGufNeO.woff2 | 18748 | src/index.css -> @fontsource-variable/inter |
| frontend/dist/assets/inter-greek-ext-wght-normal-DlzME5K_.woff2 | 11232 | src/index.css -> @fontsource-variable/inter |
| frontend/dist/assets/inter-greek-wght-normal-CkhJZR-_.woff2 | 18996 | src/index.css -> @fontsource-variable/inter |
| frontend/dist/assets/inter-latin-ext-wght-normal-DO1Apj_S.woff2 | 85068 | src/index.css -> @fontsource-variable/inter |
| frontend/dist/assets/inter-latin-wght-normal-Dx4kXJAl.woff2 | 48256 | src/index.css -> @fontsource-variable/inter |
| frontend/dist/assets/inter-vietnamese-wght-normal-CBcvBZtf.woff2 | 10252 | src/index.css -> @fontsource-variable/inter |

## Before: theme backgrounds

| Theme | Hero source | Hero bytes | Footer bytes |
| --- | --- | ---: | ---: |
| Light | solar2.jpg | 7868049 | 1257390 |
| Dark | solardark1.jpg | 13138988 | 1352969 |

The selected background is rendered for the active theme, but both original URLs are eagerly imported into the single JS bundle and both originals are emitted.

## After: production bundle and before/after table

Final production build uses the same Node/Vite versions and gzip method as the baseline. Vite reports no chunk-size or future/native-loader configuration warnings. The largest chunk is under 500 kB, so no manualChunks or chunkSizeWarningLimit override was added.

| Metric | Before raw bytes | Before gzip bytes | After raw bytes | After gzip bytes |
| --- | ---: | ---: | ---: | ---: |
| Largest JS chunk | 635027 | 194029 | 252086 | 79318 |
| Landing initial JS | 635027 | 194029 | 444658 | 142907 |
| Dashboard initial JS (authenticated, panels closed) | 635027 | 194029 | 490921 | 154593 |
| All JS chunks combined | 635027 | 194029 | 647997 | 205438 |
| Global CSS | 43819 | 8404 | 43751 | 8439 |

Initial JS is the deduplicated manifest static-import closure, including the route selected after the app entry. Gzip totals sum the individually compressed files (separate HTTP responses), not a concatenated archive. React.lazy defers every route and the Settings, ChatPage/react-markdown and CommentsPage panels; loading states are exposed through role=status. Chat is absent from both initial closures, and Dashboard is absent from the landing closure. All-JS totals can grow slightly from splitting and responsive-image metadata; initial-route totals are the relevant transfer budget.

### Every production JS/CSS chunk (after)

Before: one JS chunk and one CSS chunk, listed above. Newly split chunks were previously part of that single JS file.

| Chunk | After raw bytes | After gzip bytes |
| --- | ---: | ---: |
| assets/index-B3_lJPUo.js | 252086 | 79318 |
| assets/proxy-Dnu31ggS.js | 120375 | 38743 |
| assets/ChatPage-By-XingF.js | 118345 | 35772 |
| assets/Button-jGoq9zq0.js | 48732 | 16183 |
| assets/index-CSjwIPyp.css | 43751 | 8439 |
| assets/Dashboard-BJ3wMEYt.js | 34855 | 7908 |
| assets/useContentQueries-D40tYQaa.js | 16357 | 5129 |
| assets/HomePage-27gK3pBN.js | 9607 | 3420 |
| assets/jsx-runtime-bkCx-4t7.js | 9119 | 3510 |
| assets/ContentPreview-Dd6dVQ12.js | 8298 | 3199 |
| assets/Settings-DEqVkmoI.js | 5618 | 1613 |
| assets/CommentsPage-Bgs_FH5K.js | 4683 | 2034 |
| assets/Shareboard-BadpnOwz.js | 4681 | 2072 |
| assets/Navbar-CbCoEuFI.js | 4336 | 1395 |
| assets/LoginPage-CujWlr0p.js | 3055 | 1273 |
| assets/InfoPage-CcjPDI4u.js | 2785 | 1295 |
| assets/SignupPage-Crr2Vj-9.js | 2706 | 1147 |
| assets/NotFound-BCoS18EO.js | 733 | 455 |
| assets/Fields-DucWpijp.js | 696 | 265 |
| assets/InputBox-hXt1aybu.js | 527 | 369 |
| assets/link-n-bLoJ0B.js | 246 | 187 |
| assets/arrow-up-right-g9EHQDst.js | 157 | 151 |

### Initial-route file closure

Landing:

- assets/index-B3_lJPUo.js
- assets/jsx-runtime-bkCx-4t7.js
- assets/HomePage-27gK3pBN.js
- assets/Button-jGoq9zq0.js
- assets/proxy-Dnu31ggS.js
- assets/arrow-up-right-g9EHQDst.js
- assets/link-n-bLoJ0B.js
- assets/Navbar-CbCoEuFI.js

Dashboard:

- assets/index-B3_lJPUo.js
- assets/jsx-runtime-bkCx-4t7.js
- assets/Dashboard-BJ3wMEYt.js
- assets/Button-jGoq9zq0.js
- assets/proxy-Dnu31ggS.js
- assets/Fields-DucWpijp.js
- assets/ContentPreview-Dd6dVQ12.js
- assets/useContentQueries-D40tYQaa.js
- assets/arrow-up-right-g9EHQDst.js
- assets/link-n-bLoJ0B.js

### Image bytes per theme

| Metric | Before bytes | After AVIF bytes | After WebP fallback bytes |
| --- | ---: | ---: | ---: |
| Light hero at 1920px | 7868049 | 52118 | 65934 |
| Dark hero at 1920px | 13138988 | 94710 | 148616 |
| Light footer at 1920px | 1257390 | 56385 | 84592 |
| Dark footer at 1920px | 1352969 | 62090 | 97644 |

| Full landing-image budget by active theme | Before bytes | After bytes |
| --- | ---: | ---: |
| Light | 10595438 | 318695 |
| Dark | 15626184 | 366197 |

This conservative image budget counts unique selected-theme hero and footer at 1920px, all four marketing photos at 1280px, 32px branding (black + white for light; shared white for dark), and the 32px WebP favicon. After uses AVIF plus that favicon. It is a declared full-page/DPR1 asset budget, not a browser waterfall: responsive selection, lazy loading, cache reuse, viewport, and DPR change actual requests. In particular, the footer may select 1280px at desktop widths. It excludes third-party embeds/user uploads and fonts. AVIF hero-only savings exceed 99% per theme at the specified 1920px width.

All 58 responsive variant files together occupy 2,318,161 bytes; browsers request one format/width for the active theme, not all variants. Production output was scanned: none of the 13 original image filenames from design-source/ were emitted. There are no active video imports. Image grid thumbnails use lazy loading/async decoding; Cloudinary image/upload URLs receive f_auto,q_auto,w_600 after existing transforms, while detail and unrelated URLs are preserved. External upload/download sizes were not measured because live services were not contacted.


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

## Unused asset deletion evidence (item 2)

Before deletion, `rg -n "bg-trans-|orange-gradient-|orange-bg-1|transparent-bg-|solar1|solarvid|solarNew|favicon.svg|icons.svg|assets/fonts" frontend/src frontend/index.html` returned no matches after removing the obsolete commented imports in the hero/footer. TypeScript import scanning likewise found no live imports. Both public SVG filenames have no source/HTML references. Each src/assets/fonts file was byte-for-byte identical to public/fonts/<same name>; CSS only references /fonts/... under public.

| Deleted file | Bytes | Evidence |
| --- | ---: | --- |
| frontend/src/assets/images/bg-trans-1.png | 766179 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/bg-trans-2.png | 2357044 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/bg-trans-3.png | 3108733 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/orange-bg-1.jpg | 120380 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/orange-gradient-1.jpg | 193500 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/orange-gradient-2.jpg | 213718 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/orange-gradient-3.jpg | 212468 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/solar1.png | 1389391 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/solarNewDark.jpg | 11787791 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/solarNewLight.jpg | 7570052 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/solarvid.mp4 | 13215340 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/transparent-bg-1.png | 1593559 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/transparent-bg-2.png | 1538207 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/transparent-bg-3.png | 1036693 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/transparent-bg-4.png | 740834 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/images/transparent-bg-5.png | 1099360 | No source/HTML import, URL, or filename reference. |
| frontend/src/assets/fonts/Advercase-Bold.ttf | 89816 | No src import; identical public/fonts copy retained, referenced by CSS. |
| frontend/src/assets/fonts/Advercase-Regular.ttf | 90880 | No src import; identical public/fonts copy retained, referenced by CSS. |
| frontend/src/assets/fonts/AppleGaramond-Bold.ttf | 47264 | No src import; identical public/fonts copy retained, referenced by CSS. |
| frontend/src/assets/fonts/AppleGaramond-BoldItalic.ttf | 45724 | No src import; identical public/fonts copy retained, referenced by CSS. |
| frontend/src/assets/fonts/AppleGaramond-Italic.ttf | 46560 | No src import; identical public/fonts copy retained, referenced by CSS. |
| frontend/src/assets/fonts/AppleGaramond-Light.ttf | 47824 | No src import; identical public/fonts copy retained, referenced by CSS. |
| frontend/src/assets/fonts/AppleGaramond-LightItalic.ttf | 46068 | No src import; identical public/fonts copy retained, referenced by CSS. |
| frontend/src/assets/fonts/AppleGaramond.ttf | 47476 | No src import; identical public/fonts copy retained, referenced by CSS. |
| frontend/public/favicon.svg | 9522 | No source/HTML reference; active favicon is /media/orange-logo-32.webp. |
| frontend/public/icons.svg | 5031 | No source/HTML reference; active favicon is /media/orange-logo-32.webp. |

Total removed from the working tree: 47419414 bytes across 26 files. Git history retains prior revisions.

## Vite configuration (item 4)

Kept Vite 8.3.8 and the default config loader. Replaced __dirname/path.resolve with fileURLToPath(new URL("./src", import.meta.url)), preserving the absolute @ alias. The installed version's compatibility warning explicitly identified __dirname. The following production build emitted neither the native-loader warning nor the >500 kB chunk warning. No warning-limit changes, manual vendor chunks, or major upgrades were used. The [Vite config documentation](https://vite.dev/config/) describes native ESM configuration loading, and [alias documentation](https://vite.dev/config/shared-options.html#resolve-alias) requires absolute filesystem aliases. We did not force native TypeScript loading on the older Node 22 patch in this workspace.

## Fonts (item 6)

Verified all eight custom @font-face rules and all seven imported Inter Variable unicode-range faces use font-display: swap. Exactly two same-origin, anonymous-CORS font preloads were added: /fonts/AppleGaramond.ttf (47,476 bytes) and /fonts/Advercase-Regular.ttf (90,880 bytes). These match the hero headline/search and navigation/display headings above the fold. Other weights, italic faces, and Inter subsets remain on demand; they are not preloaded. Total explicit font preload bytes: 138,356. The existing font families, CSS weights, public font files, and rendered typography are retained.

## Verification and limits

Local CI sequence completed: backend npm ci, typecheck, 126 tests in 15 files, and build; frontend npm ci, typecheck, lint (zero errors/warnings), 119 tests in 15 files, and production build with --manifest. Image tests cover active-theme picture selection, loading priority, Cloudinary resizing, detail originals and non-Cloudinary URLs. Route loading and the existing keyboard/accessibility regressions pass. The original-image output scan found zero originals.

The frontend install reports zero advisories. On 2026-12-09, backend npm ci/npm audit reported three critical advisories in the dev-only mongodb-memory-server -> mongodb-memory-server-core -> mongodb chain. npm identifies a major mongodb-memory-server 12 upgrade as the available fix; dependency upgrades are outside this performance task, so no audit fix --force was applied.

No live server, real database, live upload/third-party embed, browser waterfall, LCP benchmark, or visual layout smoke was run. The before/after numbers are reproducible production-artifact byte counts and explicit image budgets, not claims of measured end-user timing.
