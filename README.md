# Coffee with Tools

86 free tools that run fully in the browser (no upload): 27 for PDF, 59 for images, audio and video, text, business, files, calculators and code.

- `public/app.js`: shared helpers, the 27 PDF tools, home page and routing.
- `public/style.css`: the theme (wrestling poster + fruit stickers + order ticket). Fonts are in `public/fonts/` (Anybody and Familjen Grotesk, both OFL).
- `public/more.js`: 50 of the other tools. `public/extra/`: 9 more.

Static site in `public/`. No build step. Libraries are copied into `public/vendor/` from npm: @cantoo/pdf-lib (adds passwords), pdfjs-dist, fflate, marked, dompurify, gifenc, jsbarcode, qrcode-generator. Icons come from @phosphor-icons/core.

Run locally: `cd public && python3 -m http.server 8791`, then open http://127.0.0.1:8791/

Deploy: Vercel, output directory `public`. Bump `VERSION` in `public/sw.js` on every release.

"Coffee with Tools" is a working name. It has not been checked for trademarks.
