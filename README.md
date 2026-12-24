# PDF Bench

Free PDF tools that run fully in the browser (no upload): merge, split, organize, compress, sign & fill, images to PDF, PDF to images, page numbers, watermark, rotate, remove pages, PDF to text, edit properties.

Static site in `public/`. No build step. Libraries are copied into `public/vendor/` from npm (pdf-lib 1.17.1, pdfjs-dist 6.5.438, fflate 0.8.4).

Run locally: `cd public && python3 -m http.server 8791`, then open http://127.0.0.1:8791/

Deploy: Vercel, output directory `public`. Bump `VERSION` in `public/sw.js` on every release.
