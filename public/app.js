import { zipSync } from './vendor/fflate.mjs';
import { ICONS } from './icons.js';
import { cheer, soundOn, setSound } from './sound.js';
import { moreTools } from './more.js';
import extraImages from './extra/images.js';
import extraMedia from './extra/media.js';
import extraData from './extra/data.js';

// The PDF libraries are big, so they load only when a tool needs them (not on the home page).
let pdfjs, pdfReady;
const PDF_MAKERS = ['invoice', 'passport-photo'];
const loadPdf = () => pdfReady ||= Promise.all([
  import('./vendor/pdf.min.mjs').then((m) => { m.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs'; pdfjs = m; }),
  new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/pdf-lib.min.js'; s.onload = res; s.onerror = () => { s.remove(); rej(new Error('load')); }; document.head.append(s); }),
]).catch((e) => { pdfReady = null; throw e; });
const L = () => window.PDFLib; // @cantoo/pdf-lib (pdf-lib fork with encryption support)

/* ================= helpers ================= */
const $ = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};
const icon = (name, size = 20) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 256 256'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'currentColor'); s.setAttribute('aria-hidden', 'true'); s.classList.add('i');
  s.innerHTML = ICONS[name] || '';
  return s;
};
const fmtSize = (n) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
const baseName = (n) => n.replace(/\.[^.]+$/, '');
const canvasBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));
const blobBytes = async (b) => new Uint8Array(await b.arrayBuffer());
const MM = 72 / 25.4;
const SIZES = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008], a3: [841.89, 1190.55], a5: [419.53, 595.28] };

let lastDownload = null, working = 0; // while a tool works, its sound waits for the end
function download(bytes, name, type = 'application/pdf') {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type });
  lastDownload = { blob, name };
  const url = URL.createObjectURL(blob);
  const a = $('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  if (!working) cheer();
}
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', txt: 'text/plain', pdf: 'application/pdf' };
const guessType = (n) => TYPES[n.split('.').pop().toLowerCase()] || 'application/octet-stream';
function downloadMany(files, zipName) {
  if (files.length === 1) return download(files[0].bytes, files[0].name, guessType(files[0].name));
  const map = {}, used = new Set();
  for (const f of files) {
    let n = f.name, i = 1;
    while (used.has(n)) n = f.name.replace(/(\.[^.]+)$/, `-${i++}$1`);
    used.add(n); map[n] = [f.bytes, { level: 0 }];
  }
  download(zipSync(map), zipName, 'application/zip');
}

function friendly(err) {
  const m = String((err && (err.message || err)) || 'Unknown error');
  if (err?.name === 'PasswordException' || /password/i.test(m)) return m.includes('No password') ? 'This PDF needs its password to open.' : 'This PDF is locked with a password. Use the right password, then try again.';
  if (err?.name === 'InvalidPDFException' || /Invalid PDF|No PDF header|Failed to parse/i.test(m)) return 'This file is damaged or is not a real PDF. Try the Repair PDF tool.';
  return m;
}

/* ---------- file sniffing: many "PDFs" from phones are really JPG photos ---------- */
function sniff(b) {
  const h = (i, s) => s.split('').every((c, k) => b[i + k] === c.charCodeAt(0));
  for (let i = 0; i < Math.min(1024, b.length - 4); i++) if (b[i] === 0x25 && h(i, '%PDF')) return 'pdf';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && h(1, 'PNG')) return 'png';
  if (h(0, 'RIFF') && h(8, 'WEBP')) return 'webp';
  if (h(0, 'GIF8')) return 'gif';
  if (h(0, 'BM')) return 'bmp';
  return null;
}
async function asPdf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (kind === 'pdf') return { bytes };
  if (kind) {
    const out = await imagesToPdfBytes([new Blob([bytes], { type: 'image/' + kind })], { size: 'a4', orient: 'auto', margin: 20 });
    return { bytes: out, note: `"${file.name}" is really a ${kind.toUpperCase()} photo, so it was turned into a PDF page.` };
  }
  throw new Error(`"${file.name}" is not a PDF or a photo.`);
}

/* ---------- opening PDFs (with password support) ---------- */
function askPassword(host, fileName, wrong) {
  return new Promise((resolve) => {
    const input = $('input', { type: 'password', autocomplete: 'off', 'aria-label': 'Password' });
    const box = $('form', { class: 'pw card', onsubmit: (e) => { e.preventDefault(); box.remove(); resolve(input.value); } },
      $('div', { class: 'pw-h' }, icon('lock', 22), $('strong', {}, wrong ? 'Wrong password. Try again.' : `"${fileName}" is locked`)),
      $('p', { class: 'hint' }, 'Type its password to open it. The password stays on this device.'),
      $('div', { class: 'row' }, input, $('button', { class: 'btn', type: 'submit' }, 'Open'), $('button', { class: 'btn ghost', type: 'button', onclick: () => { box.remove(); resolve(null); } }, 'Cancel')));
    host.append(box); input.focus();
  });
}
async function openPdf(file, askHost) {
  const { bytes, note } = await asPdf(file);
  let password;
  for (;;) {
    try {
      const pdf = await pdfjs.getDocument({ data: bytes.slice(), password, isEvalSupported: false }).promise;
      return { file, bytes, pdf, password, note, name: baseName(file.name) };
    } catch (e) {
      if (e?.name !== 'PasswordException') throw e;
      password = await askPassword(askHost, file.name, password != null);
      if (password == null) throw new Error('No password given.');
    }
  }
}
async function loadLib(ctx) {
  const P = L().PDFDocument;
  try { return await P.load(ctx.bytes, { updateMetadata: false }); }
  catch (e) { if (!/encrypt/i.test(e.message)) throw e; }
  // restricted PDFs (no open password) decrypt with an empty password
  const doc = await P.load(ctx.bytes, { updateMetadata: false, password: ctx.password ?? '' });
  // the library leaves the old encryption record in the file; remove it or the saved copy still looks locked
  const N = L().PDFName;
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof L().PDFDict && obj.get(N.of('Filter')) === N.of('Standard') && obj.has(N.of('O')) && obj.has(N.of('U'))) doc.context.delete(ref);
  }
  return doc;
}

async function renderPage(pdf, n, { width, scale } = {}) {
  const page = await pdf.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: scale || width / base.width });
  const canvas = $('canvas');
  canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, viewport: vp }).promise;
  return { canvas, vp, page, base };
}

/** Turn pages into pictures (compress, grayscale, repair). */
async function rasterize(pdf, { dpi = 150, q = 0.8, gray = false, say = () => {} }) {
  const doc = await L().PDFDocument.create();
  for (let i = 1; i <= pdf.numPages; i++) {
    say(`Page ${i} of ${pdf.numPages}…`);
    const { canvas, base } = await renderPage(pdf, i, { scale: dpi / 72 });
    if (gray) toGray(canvas);
    const jpg = await doc.embedJpg(await blobBytes(await canvasBlob(canvas, 'image/jpeg', q)));
    doc.addPage([base.width, base.height]).drawImage(jpg, { x: 0, y: 0, width: base.width, height: base.height });
    canvas.width = canvas.height = 0;
  }
  return doc;
}
function toGray(canvas, contrast = 1) {
  const ctx = canvas.getContext('2d');
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height); const a = d.data;
  for (let j = 0; j < a.length; j += 4) {
    let y = a[j] * 0.299 + a[j + 1] * 0.587 + a[j + 2] * 0.114;
    if (contrast !== 1) y = Math.max(0, Math.min(255, (y - 128) * contrast + 140));
    a[j] = a[j + 1] = a[j + 2] = y;
  }
  ctx.putImageData(d, 0, 0);
}

async function imagesToPdfBytes(blobs, { size = 'a4', orient = 'auto', margin = 20, scan = false, say = () => {} }) {
  const doc = await L().PDFDocument.create();
  for (const [i, b] of blobs.entries()) {
    say(`Adding image ${i + 1} of ${blobs.length}…`);
    const bmp = await createImageBitmap(b); // applies the photo's own rotation
    const c = $('canvas'); c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d');
    const png = b.type === 'image/png' && !scan;
    if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(bmp, 0, 0); bmp.close();
    if (scan) toGray(c, 1.35);
    const img = png ? await doc.embedPng(await blobBytes(await canvasBlob(c, 'image/png'))) : await doc.embedJpg(await blobBytes(await canvasBlob(c, 'image/jpeg', 0.9)));
    c.width = c.height = 0;
    let pw, ph;
    if (size === 'fit') { pw = img.width * 0.75 + 2 * margin; ph = img.height * 0.75 + 2 * margin; }
    else {
      [pw, ph] = SIZES[size];
      if (orient === 'landscape' || (orient === 'auto' && img.width > img.height)) [pw, ph] = [ph, pw];
    }
    const k = Math.min((pw - 2 * margin) / img.width, (ph - 2 * margin) / img.height);
    const w = img.width * k, h = img.height * k;
    doc.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return doc.save();
}

/** Parse "1-3, 5, 8-" into groups of 0-based page indexes. */
function parseRanges(str, max) {
  const groups = [];
  for (const raw of str.split(',')) {
    const p = raw.trim();
    if (!p) continue;
    const m = p.match(/^(\d*)\s*-\s*(\d*)$/);
    let a, b;
    if (m) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : max; }
    else if (/^\d+$/.test(p)) a = b = +p;
    else throw new Error(`"${p}" is not a page or range. Use forms like 3 or 2-5.`);
    if (a < 1 || b > max || a > b) throw new Error(`"${p}" is outside pages 1 to ${max}.`);
    const g = []; for (let i = a; i <= b; i++) g.push(i - 1);
    groups.push(g);
  }
  if (!groups.length) throw new Error('Type at least one page or range.');
  return groups;
}
function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return L().rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
/** The library silently draws "?" for letters a font lacks, so compare with the font's own list instead of waiting for an error. */
const fontSets = new WeakMap();
function canEncode(font, text) {
  if (!fontSets.has(font)) fontSets.set(font, new Set(font.getCharacterSet()));
  const set = fontSets.get(font);
  return [...text].every((c) => c === '\n' || c === '\r' || c === '\t' || set.has(c.codePointAt(0)));
}
/** Text that the built-in fonts can't encode (non-Latin scripts) is drawn as an image instead. */
async function textPng(text, sizePt, color, family = 'Helvetica, Arial, sans-serif', weight = '') {
  const k = 4, c = $('canvas'), ctx = c.getContext('2d');
  const font = `${weight} ${sizePt * k}px ${family}`;
  ctx.font = font;
  const lines = text.split('\n');
  const w = Math.max(1, ...lines.map((l) => ctx.measureText(l).width));
  const lh = sizePt * k * 1.2;
  c.width = Math.ceil(w + 4 * k); c.height = Math.ceil(lh * lines.length);
  ctx.font = font; ctx.fillStyle = color; ctx.textBaseline = 'top';
  lines.forEach((l, i) => ctx.fillText(l, 2 * k, i * lh + sizePt * k * 0.1));
  return { bytes: await blobBytes(await canvasBlob(c, 'image/png')), w: c.width / k, h: c.height / k };
}

/* ================= shared UI ================= */
function accepts(f, accept) {
  if (!accept) return true;
  return accept.split(',').some((a) => {
    a = a.trim();
    if (a.startsWith('.')) return f.name.toLowerCase().endsWith(a);
    if (a.endsWith('/*')) return f.type.startsWith(a.slice(0, -1));
    return f.type === a;
  });
}
function dropzone({ accept, multiple, onFiles, label, capture }) {
  const input = $('input', { type: 'file', accept, multiple: multiple || null, capture: capture || null, class: 'vh', tabindex: '-1' });
  const btn = $('button', { class: 'btn big', type: 'button', onclick: () => input.click() }, icon(capture ? 'camera' : 'upload-simple', 20), label);
  const zone = $('div', { class: 'drop' }, input, btn, $('p', {}, capture ? 'On a phone this opens the camera.' : 'or drop files here'));
  const take = (list) => {
    const arr = [...list];
    // PDF tools also take photos (some "PDFs" are photos in disguise)
    const ok = arr.filter((f) => accepts(f, accept) || (accept.includes('pdf') && (f.type.startsWith('image/') || f.type === '')));
    if (ok.length) onFiles(multiple ? ok : [ok[0]]);
    else if (arr.length) alert('That file type does not work with this tool.');
  };
  input.addEventListener('change', () => { take(input.files); input.value = ''; });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); take(e.dataTransfer.files); });
  zone.pick = () => input.click();
  return zone;
}
function statusBox() {
  const el = $('div', { class: 'status', role: 'status', 'aria-live': 'polite' });
  el.set = (kind, msg, extra) => { el.className = 'status show ' + kind; el.replaceChildren(icon(kind === 'ok' ? 'check' : kind === 'err' ? 'x' : 'arrow-clockwise', 18), $('span', {}, msg), extra || ''); };
  el.clear = () => { el.className = 'status'; el.replaceChildren(); };
  return el;
}
async function run(btn, status, fn) {
  const label = [...btn.childNodes];
  btn.disabled = true; btn.replaceChildren($('span', { class: 'spin', 'aria-hidden': 'true' }), 'Working…');
  status.set('info', 'Working… big files can take a little while.');
  const before = lastDownload; working++;
  try {
    const msg = await fn((m) => status.set('info', m));
    const again = lastDownload && lastDownload !== before ? lastDownload : null;
    status.set('ok', msg || 'Done. Your download has started.', again ? $('button', { class: 'btn ghost sm', onclick: () => download(again.blob, again.name) }, icon('download-simple', 16), 'Download again') : null);
    cheer();
  } catch (e) {
    console.error(e);
    status.set('err', friendly(e));
  } finally { working--; btn.disabled = false; btn.replaceChildren(...label); }
}
const field = (label, input, cls = 'f') => $('label', { class: cls }, $('span', {}, label), input);
function sel(opts, value) {
  const s = $('select');
  for (const [v, t] of opts) s.append($('option', { value: v, selected: String(v) === String(value) || null }, t));
  return s;
}
const num = (value, min, max, step = 1) => $('input', { type: 'number', value, min, max, step, inputmode: 'decimal' });
const txt = (value = '', ph = '') => $('input', { type: 'text', value, placeholder: ph });
const check = (label, on) => { const c = $('input', { type: 'checkbox', checked: on || null }); const l = $('label', { class: 'c' }, c, $('span', {}, label)); l.input = c; return l; };
const actionBtn = (label, ic, onclick) => $('button', { class: 'btn wide', onclick }, ic ? icon(ic, 20) : null, label);
const group = (...kids) => $('div', { class: 'grp' }, ...kids);

function workspace(holder) {
  const main = $('div', { class: 'ws-main' });
  const side = $('aside', { class: 'ws-side' });
  holder.append($('div', { class: 'ws' }, main, side));
  return { main, side };
}

async function previewPages(main, pdf, max = 6) {
  const strip = $('div', { class: 'strip' });
  main.append(strip);
  const n = Math.min(max, pdf.numPages);
  for (let i = 1; i <= n; i++) {
    const { canvas } = await renderPage(pdf, i, { width: 200 });
    strip.append($('figure', {}, canvas, $('figcaption', {}, `${i}`)));
  }
  if (pdf.numPages > max) strip.append($('div', { class: 'more' }, `+${pdf.numPages - max} more`));
}

/** Single-PDF tools: pick a file, then a workspace with the tool's options on the side. */
function singlePdf(body, build, { preview = true } = {}) {
  const holder = $('div');
  const zone = dropzone({ accept: 'application/pdf,.pdf', label: 'Select PDF file', onFiles: ([f]) => open(f) });
  body.append(zone, holder);
  async function open(file) {
    holder.replaceChildren($('p', { class: 'hint center' }, `Opening ${file.name}…`));
    zone.style.display = 'none';
    try {
      const ctx = await openPdf(file, holder);
      holder.replaceChildren();
      const ws = workspace(holder);
      ws.main.append($('div', { class: 'filebar' }, icon('file-pdf', 22),
        $('div', { class: 'fn' }, $('strong', {}, file.name), $('span', {}, `${ctx.pdf.numPages} page${ctx.pdf.numPages > 1 ? 's' : ''} · ${fmtSize(ctx.bytes.length)}`)),
        $('button', { class: 'btn ghost sm', onclick: () => { holder.replaceChildren(); zone.style.display = ''; zone.pick(); } }, 'Change file')));
      if (ctx.note) ws.main.append($('div', { class: 'status show info' }, icon('image', 18), $('span', {}, ctx.note)));
      Object.assign(ctx, ws);
      await build(ctx);
      if (preview) await previewPages(ws.main, ctx.pdf);
    } catch (e) {
      console.error(e);
      zone.style.display = '';
      holder.replaceChildren($('div', { class: 'status show err' }, icon('x', 18), $('span', {}, friendly(e))));
    }
  }
}

/** Reorderable list of files (merge, images to PDF). */
function fileList(files, onChange, thumbs) {
  const ul = $('ul', { class: 'files' });
  const draw = () => {
    ul.replaceChildren(...files.map((f, i) => $('li', {},
      thumbs ? $('img', { src: f.url, alt: '' }) : $('span', { class: 'fi' }, icon(f.file.type.startsWith('image/') ? 'image' : /\.pdf$/i.test(f.file.name) ? 'file-pdf' : 'package', 20)),
      $('span', { class: 'nm', title: f.file.name }, f.file.name),
      $('span', { class: 'sz' }, fmtSize(f.file.size)),
      $('button', { class: 'ib', title: 'Move up', 'aria-label': `Move ${f.file.name} up`, disabled: i === 0 || null, onclick: () => { [files[i - 1], files[i]] = [files[i], files[i - 1]]; draw(); } }, icon('arrow-up', 16)),
      $('button', { class: 'ib', title: 'Move down', 'aria-label': `Move ${f.file.name} down`, disabled: i === files.length - 1 || null, onclick: () => { [files[i + 1], files[i]] = [files[i], files[i + 1]]; draw(); } }, icon('arrow-down', 16)),
      $('button', { class: 'ib', title: 'Remove', 'aria-label': `Remove ${f.file.name}`, onclick: () => { files.splice(i, 1); draw(); } }, icon('x', 16)))));
    onChange();
  };
  draw();
  ul.redraw = draw;
  return ul;
}

/* ================= tools ================= */
const CATS = [['all', 'All'], ['pdf', 'PDF'], ['image', 'Image'], ['media', 'Audio and video'], ['text', 'Text'], ['business', 'Business'], ['files', 'Files'], ['calc', 'Calculators'], ['dev', 'Developer']];
const PDF_GROUPS = [['organize', 'Organize'], ['optimize', 'Optimize'], ['convert', 'Convert'], ['edit', 'Edit'], ['security', 'Security']];
/** Shown first in the PDF section of the All tab. */
const PDF_TOP = ['merge', 'compress', 'edit', 'sign', 'images-to-pdf', 'split', 'unlock', 'organize'];
/** Clean-up jobs (recorders, timers, voices) that run when the visitor leaves a tool. */
const leaving = [];
const onLeave = (fn) => leaving.push(fn);
const TOOLS = [
  { id: 'merge', cat: 'organize', ic: 'files', title: 'Merge PDF', desc: 'Join PDFs and photos into one file, in the order you want.', run: merge },
  { id: 'split', cat: 'organize', ic: 'scissors', title: 'Split PDF', desc: 'Cut a PDF into single pages or page ranges.', run: split },
  { id: 'extract-pages', cat: 'organize', ic: 'export', title: 'Extract pages', desc: 'Pull the pages you pick into a new PDF.', run: extractPages },
  { id: 'organize', cat: 'organize', ic: 'squares-four', title: 'Organize PDF', desc: 'Drag pages to reorder, rotate or delete them.', run: organize },
  { id: 'remove-pages', cat: 'organize', ic: 'trash', title: 'Remove pages', desc: 'Delete the pages you list and keep the rest.', run: removePages },
  { id: 'rotate', cat: 'organize', ic: 'arrow-clockwise', title: 'Rotate PDF', desc: 'Turn all pages, or only some, the right way up.', run: rotate },
  { id: 'pages-per-sheet', cat: 'organize', ic: 'grid-four', title: 'Pages per sheet', desc: 'Print 2 or 4 pages on one sheet to save paper.', run: nUp },
  { id: 'compress', cat: 'optimize', ic: 'arrows-in', title: 'Compress PDF', desc: 'Make scanned and photo-heavy PDFs much smaller.', run: compress },
  { id: 'grayscale', cat: 'optimize', ic: 'circle-half', title: 'Grayscale PDF', desc: 'Turn a colour PDF black and white for cheaper printing.', run: grayscale },
  { id: 'repair', cat: 'optimize', ic: 'wrench', title: 'Repair PDF', desc: 'Rescue a damaged PDF that will not open.', run: repair },
  { id: 'images-to-pdf', cat: 'convert', ic: 'image', title: 'JPG to PDF', desc: 'Turn JPG, PNG or WebP photos into one PDF.', run: (b) => imagesToPdf(b, false) },
  { id: 'scan-to-pdf', cat: 'convert', ic: 'camera', title: 'Scan to PDF', desc: 'Photograph paper documents and get a clean PDF.', run: (b) => imagesToPdf(b, true) },
  { id: 'text-to-pdf', cat: 'convert', ic: 'text-aa', title: 'Text to PDF', desc: 'Paste or type text and save it as a neat PDF.', run: textToPdf },
  { id: 'pdf-to-images', cat: 'convert', ic: 'images', title: 'PDF to JPG', desc: 'Save every page as a JPG or PNG picture.', run: pdfToImages },
  { id: 'pdf-to-text', cat: 'convert', ic: 'text-align-left', title: 'PDF to text', desc: 'Copy out all the text of a PDF as a .txt file.', run: pdfToText },
  { id: 'edit', cat: 'edit', ic: 'pencil-simple', title: 'Edit PDF', desc: 'Add text, pictures, highlights and white-out.', run: (b) => editor(b, 'edit') },
  { id: 'sign', cat: 'edit', ic: 'signature', title: 'Sign PDF', desc: 'Draw or type your signature, add dates and ticks.', run: (b) => editor(b, 'sign') },
  { id: 'fill-forms', cat: 'edit', ic: 'textbox', title: 'Fill PDF forms', desc: 'Type into the form fields a PDF already has.', run: fillForms },
  { id: 'page-numbers', cat: 'edit', ic: 'list-numbers', title: 'Page numbers', desc: 'Number pages in the place and style you want.', run: pageNumbers },
  { id: 'watermark', cat: 'edit', ic: 'drop', title: 'Watermark', desc: 'Stamp text like DRAFT or CONFIDENTIAL on pages.', run: watermark },
  { id: 'crop', cat: 'edit', ic: 'crop', title: 'Crop PDF', desc: 'Trim the edges of pages to cut out margins.', run: crop },
  { id: 'resize', cat: 'edit', ic: 'arrows-out', title: 'Resize pages', desc: 'Fit every page to A4, Letter or another size.', run: resize },
  { id: 'flatten', cat: 'edit', ic: 'stack-simple', title: 'Flatten PDF', desc: 'Lock filled form fields so they can no longer change.', run: flatten },
  { id: 'metadata', cat: 'edit', ic: 'tag', title: 'Edit properties', desc: 'Change or wipe the title, author and hidden details.', run: metadata },
  { id: 'protect', cat: 'security', ic: 'lock', title: 'Protect PDF', desc: 'Lock a PDF with a password before you share it.', run: protect },
  { id: 'unlock', cat: 'security', ic: 'lock-open', title: 'Unlock PDF', desc: 'Remove the password from a PDF you can open.', run: unlock },
  { id: 'redact', cat: 'security', ic: 'eye-slash', title: 'Redact PDF', desc: 'Black out private details for good, not just on top.', run: (b) => editor(b, 'redact') },
].map((t) => ({ ...t, group: t.cat, cat: 'pdf', tags: 'pdf' }));
const KIT = { $, icon, dropzone, statusBox, run, field, sel, num, txt, check, actionBtn, group, workspace, download, downloadMany, fmtSize, baseName, canvasBlob, blobBytes, fileList, textPng, canEncode, L, SIZES, onLeave, cheer };
TOOLS.push(...moreTools(KIT), ...extraImages(KIT), ...extraMedia(KIT), ...extraData(KIT));

/* ---------- Organize ---------- */
function merge(body) {
  const files = [];
  const status = statusBox();
  const ask = $('div');
  const ws = $('div', { style: 'display:none' });
  const btn = actionBtn('Merge PDF', 'files', () => run(btn, status, async (say) => {
    if (files.length < 2) throw new Error('Add at least two files.');
    const out = await L().PDFDocument.create();
    const notes = [];
    for (const [i, f] of files.entries()) {
      say(`Adding ${i + 1} of ${files.length}: ${f.file.name}`);
      let ctx;
      try { ctx = await openPdf(f.file, ask); }
      catch (e) { throw new Error(`${f.file.name}: ${friendly(e)}`); }
      if (ctx.note) notes.push(ctx.note);
      const src = await loadLib(ctx);
      (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p));
      await ctx.pdf.loadingTask?.destroy();
    }
    const bytes = await out.save();
    download(bytes, 'merged.pdf');
    return `Done: ${out.getPageCount()} pages, ${fmtSize(bytes.length)}.` + (notes.length ? ` ${notes.length} file${notes.length > 1 ? 's were' : ' was'} really a photo and became a page.` : '');
  }));
  const count = $('strong');
  const addFiles = (fs) => { files.push(...fs.map((file) => ({ file }))); list.redraw(); };
  const zone = dropzone({ accept: 'application/pdf,.pdf,image/*', multiple: true, label: 'Select PDF files', onFiles: addFiles });
  const list = fileList(files, () => { ws.style.display = files.length ? '' : 'none'; zone.style.display = files.length ? 'none' : ''; count.textContent = `${files.length} file${files.length === 1 ? '' : 's'}`; });
  const add = dropzone({ accept: 'application/pdf,.pdf,image/*', multiple: true, label: 'Add more files', onFiles: addFiles });
  add.classList.add('slim');
  const holder = $('div');
  ws.append(holder);
  const w = workspace(holder);
  w.main.append($('div', { class: 'card' }, $('div', { class: 'card-h' }, count, $('span', { class: 'hint' }, 'Use the arrows to set the order')), list), add, ask);
  w.side.append(group($('p', { class: 'hint' }, 'Photos, and phone "PDFs" that are really photos, become A4 pages automatically.')), btn, status);
  body.append(zone, ws);
}

function split(body) {
  singlePdf(body, ({ side, pdf, name, ...ctx }) => {
    const mode = sel([['each', 'Every page as its own PDF'], ['ranges', 'Each range as its own PDF'], ['every', 'Every N pages']], 'each');
    const ranges = txt('', `e.g. 1-3, 5, 8-${pdf.numPages}`);
    const every = num(2, 1, pdf.numPages);
    const rf = field('Ranges', ranges); const ef = field('Pages per file', every);
    const sync = () => { rf.style.display = mode.value === 'ranges' ? '' : 'none'; ef.style.display = mode.value === 'every' ? '' : 'none'; };
    mode.addEventListener('change', sync); sync();
    const status = statusBox();
    const btn = actionBtn('Split PDF', 'scissors', () => run(btn, status, async (say) => {
      const n = pdf.numPages;
      let groups;
      if (mode.value === 'each') groups = [...Array(n).keys()].map((i) => [i]);
      else if (mode.value === 'ranges') groups = parseRanges(ranges.value, n);
      else { const k = Math.max(1, +every.value | 0); groups = []; for (let i = 0; i < n; i += k) groups.push([...Array(Math.min(k, n - i)).keys()].map((j) => i + j)); }
      const src = await loadLib(ctx);
      const outs = [];
      for (const [gi, g] of groups.entries()) {
        say(`Making file ${gi + 1} of ${groups.length}…`);
        const doc = await L().PDFDocument.create();
        (await doc.copyPages(src, g)).forEach((p) => doc.addPage(p));
        const label = g.length === 1 ? `page-${g[0] + 1}` : `pages-${g[0] + 1}-${g[g.length - 1] + 1}`;
        outs.push({ name: `${name}-${label}.pdf`, bytes: await doc.save() });
      }
      downloadMany(outs, `${name}-split.zip`);
      return `Done: ${outs.length} file${outs.length > 1 ? 's in one .zip' : ''}.`;
    }));
    side.append(group(field('Split mode', mode), rf, ef), btn, status);
  });
}

function extractPages(body) {
  singlePdf(body, ({ side, pdf, name, ...ctx }) => {
    const ranges = txt('', `e.g. 1-2, 5`);
    const status = statusBox();
    const btn = actionBtn('Extract pages', 'export', () => run(btn, status, async () => {
      const g = parseRanges(ranges.value, pdf.numPages).flat();
      const src = await loadLib(ctx);
      const doc = await L().PDFDocument.create();
      (await doc.copyPages(src, g)).forEach((p) => doc.addPage(p));
      download(await doc.save(), `${name}-extract.pdf`);
      return `Done: ${g.length} page${g.length > 1 ? 's' : ''} in the new PDF.`;
    }));
    side.append(group(field('Pages to keep', ranges), $('p', { class: 'hint' }, 'Pages come out in the order you type them.')), btn, status);
  });
}

function organize(body) {
  singlePdf(body, async ({ main, side, pdf, name, ...ctx }) => {
    const fresh = () => [...Array(pdf.numPages).keys()].map((i) => ({ src: i, rot: 0 }));
    const pages = fresh();
    const grid = $('div', { class: 'thumbs' });
    const status = statusBox();
    const canvases = [];
    const count = $('p', { class: 'hint' });
    let dragFrom = null;
    const draw = () => {
      grid.replaceChildren(...pages.map((p, i) => {
        const c = canvases[p.src];
        c.style.transform = `rotate(${p.rot}deg)`;
        const card = $('div', { class: 'th', draggable: 'true' },
          $('div', { class: 'im' }, c),
          $('span', { class: 'no' }, `${p.src + 1}`),
          $('div', { class: 'bar' },
            $('button', { class: 'ib', title: 'Move earlier', 'aria-label': `Move page ${p.src + 1} earlier`, disabled: i === 0 || null, onclick: () => { [pages[i - 1], pages[i]] = [pages[i], pages[i - 1]]; draw(); } }, icon('caret-left', 16)),
            $('button', { class: 'ib', title: 'Rotate', 'aria-label': `Rotate page ${p.src + 1}`, onclick: () => { p.rot = (p.rot + 90) % 360; draw(); } }, icon('arrow-clockwise', 16)),
            $('button', { class: 'ib', title: 'Delete', 'aria-label': `Delete page ${p.src + 1}`, onclick: () => { pages.splice(i, 1); draw(); } }, icon('trash', 16)),
            $('button', { class: 'ib', title: 'Move later', 'aria-label': `Move page ${p.src + 1} later`, disabled: i === pages.length - 1 || null, onclick: () => { [pages[i + 1], pages[i]] = [pages[i], pages[i + 1]]; draw(); } }, icon('caret-right', 16))));
        card.addEventListener('dragstart', (e) => { dragFrom = i; card.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; });
        card.addEventListener('dragend', () => card.classList.remove('drag'));
        card.addEventListener('dragover', (e) => { e.preventDefault(); card.classList.add('target'); });
        card.addEventListener('dragleave', () => card.classList.remove('target'));
        card.addEventListener('drop', (e) => {
          e.preventDefault(); card.classList.remove('target');
          if (dragFrom == null || dragFrom === i) return;
          const [m] = pages.splice(dragFrom, 1); pages.splice(i, 0, m); dragFrom = null; draw();
        });
        return card;
      }));
      count.textContent = `${pages.length} page${pages.length === 1 ? '' : 's'} in the new file. Drag pages to reorder.`;
    };
    const btn = actionBtn('Save PDF', 'download-simple', () => run(btn, status, async () => {
      if (!pages.length) throw new Error('You deleted every page. Keep at least one.');
      const src = await loadLib(ctx);
      const doc = await L().PDFDocument.create();
      const copied = await doc.copyPages(src, pages.map((p) => p.src));
      copied.forEach((pg, i) => {
        if (pages[i].rot) pg.setRotation(L().degrees((pg.getRotation().angle + pages[i].rot) % 360));
        doc.addPage(pg);
      });
      download(await doc.save(), `${name}-organized.pdf`);
    }));
    const reset = $('button', { class: 'btn ghost wide', onclick: () => { pages.splice(0, pages.length, ...fresh()); draw(); } }, icon('arrow-counter-clockwise', 18), 'Start over');
    main.append(count, grid);
    side.append(btn, reset, status);
    count.textContent = 'Drawing page previews…';
    for (let i = 1; i <= pdf.numPages; i++) {
      canvases.push((await renderPage(pdf, i, { width: 220 })).canvas);
      if (i % 10 === 0) count.textContent = `Drawing previews ${i} of ${pdf.numPages}…`;
    }
    draw();
  }, { preview: false });
}

function removePages(body) {
  singlePdf(body, ({ side, pdf, name, ...ctx }) => {
    const ranges = txt('', 'e.g. 2, 4-6');
    const status = statusBox();
    const btn = actionBtn('Remove pages', 'trash', () => run(btn, status, async () => {
      const drop = new Set(parseRanges(ranges.value, pdf.numPages).flat());
      if (drop.size >= pdf.numPages) throw new Error('That would remove every page. Keep at least one.');
      const src = await loadLib(ctx);
      const keep = src.getPageIndices().filter((i) => !drop.has(i));
      const doc = await L().PDFDocument.create();
      (await doc.copyPages(src, keep)).forEach((p) => doc.addPage(p));
      download(await doc.save(), `${name}-trimmed.pdf`);
      return `Done: removed ${drop.size} page${drop.size > 1 ? 's' : ''}, ${keep.length} left.`;
    }));
    side.append(group(field('Pages to remove', ranges)), btn, status);
  });
}

function rotate(body) {
  singlePdf(body, ({ side, pdf, name, ...ctx }) => {
    const by = sel([['90', 'Right (90°)'], ['180', 'Upside down (180°)'], ['270', 'Left (90°)']], '90');
    const ranges = txt('', 'All pages, or e.g. 2, 5-7');
    const status = statusBox();
    const btn = actionBtn('Rotate PDF', 'arrow-clockwise', () => run(btn, status, async () => {
      const doc = await loadLib(ctx);
      const list = ranges.value.trim() ? new Set(parseRanges(ranges.value, pdf.numPages).flat()) : null;
      doc.getPages().forEach((p, i) => { if (!list || list.has(i)) p.setRotation(L().degrees((p.getRotation().angle + +by.value) % 360)); });
      download(await doc.save(), `${name}-rotated.pdf`);
    }));
    side.append(group(field('Turn', by), field('Pages', ranges)), btn, status);
  });
}

function nUp(body) {
  singlePdf(body, ({ side, name, ...ctx }) => {
    const per = sel([['2', '2 pages per sheet'], ['4', '4 pages per sheet']], '2');
    const size = sel([['a4', 'A4'], ['letter', 'US Letter']], 'a4');
    const border = check('Thin border around each page', true);
    const status = statusBox();
    const btn = actionBtn('Make sheets', 'grid-four', () => run(btn, status, async (say) => {
      const src = await loadLib(ctx);
      const doc = await L().PDFDocument.create();
      const n = +per.value;
      let [W, H] = SIZES[size.value];
      if (n === 2) [W, H] = [H, W]; // two portrait pages side by side on a landscape sheet
      const cols = 2, rows = n / 2, m = 18;
      const cw = (W - m * (cols + 1)) / cols, ch = (H - m * (rows + 1)) / rows;
      const idx = src.getPageIndices();
      for (let i = 0; i < idx.length; i += n) {
        say(`Sheet ${i / n + 1} of ${Math.ceil(idx.length / n)}…`);
        const sheet = doc.addPage([W, H]);
        const emb = await doc.embedPdf(src, idx.slice(i, i + n));
        emb.forEach((e, k) => {
          const c = k % cols, r = Math.floor(k / cols);
          const s = Math.min(cw / e.width, ch / e.height);
          const w = e.width * s, h = e.height * s;
          const x = m + c * (cw + m) + (cw - w) / 2, y = H - (m + (r + 1) * ch + r * m) + (ch - h) / 2;
          sheet.drawPage(e, { x, y, width: w, height: h });
          if (border.input.checked) sheet.drawRectangle({ x, y, width: w, height: h, borderColor: L().rgb(0.75, 0.75, 0.78), borderWidth: 0.6 });
        });
      }
      download(await doc.save(), `${name}-${n}-per-sheet.pdf`);
      return `Done: ${doc.getPageCount()} sheet${doc.getPageCount() > 1 ? 's' : ''}.`;
    }));
    side.append(group(field('Layout', per), field('Sheet size', size), border), btn, status);
  });
}

/* ---------- Optimize ---------- */
function compress(body) {
  singlePdf(body, ({ side, pdf, name, bytes }) => {
    const level = sel([['strong', 'Smallest file'], ['balanced', 'Balanced (recommended)'], ['light', 'Best quality']], 'balanced');
    const gray = check('Black and white (even smaller)');
    const status = statusBox();
    const btn = actionBtn('Compress PDF', 'arrows-in', () => run(btn, status, async (say) => {
      const [dpi, q] = { strong: [96, 0.5], balanced: [130, 0.68], light: [170, 0.82] }[level.value];
      const out = await (await rasterize(pdf, { dpi, q, gray: gray.input.checked, say })).save();
      const saved = 1 - out.length / bytes.length;
      if (saved <= 0.02) return `This PDF is already small (${fmtSize(bytes.length)}). Compressing would make it ${fmtSize(out.length)}, so nothing was downloaded.`;
      download(out, `${name}-compressed.pdf`);
      return `Done: ${fmtSize(bytes.length)} to ${fmtSize(out.length)}, ${Math.round(saved * 100)}% smaller.`;
    }));
    side.append(group(field('Strength', level), gray, $('p', { class: 'hint' }, 'Best for scans and photos. Pages become pictures, so their text can no longer be selected.')), btn, status);
  });
}

function grayscale(body) {
  singlePdf(body, ({ side, pdf, name }) => {
    const status = statusBox();
    const btn = actionBtn('Make grayscale', 'circle-half', () => run(btn, status, async (say) => {
      download(await (await rasterize(pdf, { dpi: 150, q: 0.85, gray: true, say })).save(), `${name}-grayscale.pdf`);
    }));
    side.append(group($('p', { class: 'hint' }, 'Every page becomes a black and white picture. Text in the new file can no longer be selected.')), btn, status);
  });
}

function repair(body) {
  const status = statusBox();
  const zone = dropzone({ accept: 'application/pdf,.pdf', label: 'Select PDF file', onFiles: ([file]) => {
    const btn = $('button');
    run(btn, status, async (say) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const name = baseName(file.name);
      say('Trying to rebuild the file structure…');
      try {
        const d = await L().PDFDocument.load(bytes, { throwOnInvalidObject: false, updateMetadata: false });
        if (!d.getPageCount()) throw new Error('no pages');
        download(await d.save(), `${name}-repaired.pdf`);
        return `Repaired: ${d.getPageCount()} pages kept, text stays selectable.`;
      } catch { /* deeper repair below */ }
      say('Rebuilding each page from what can be read…');
      const pdf = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, stopAtErrors: false }).promise;
      download(await (await rasterize(pdf, { dpi: 150, q: 0.85, say })).save(), `${name}-repaired.pdf`);
      return `Repaired by redrawing ${pdf.numPages} page${pdf.numPages > 1 ? 's' : ''}. The text in this copy can no longer be selected.`;
    });
  } });
  body.append(zone, status);
}

/* ---------- Convert ---------- */
function imagesToPdf(body, scan) {
  const files = [];
  const status = statusBox();
  const size = sel([['a4', 'A4'], ['letter', 'US Letter'], ['fit', 'Same as photo']], 'a4');
  const orient = sel([['auto', 'Automatic'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], 'auto');
  const margin = sel([['0', 'None'], ['20', 'Small'], ['40', 'Large']], scan ? '0' : '20');
  const look = check('Clean document look (black and white, more contrast)', scan);
  const btn = actionBtn(scan ? 'Make PDF' : 'Convert to PDF', 'file-pdf', () => run(btn, status, async (say) => {
    if (!files.length) throw new Error('Add at least one photo.');
    const bytes = await imagesToPdfBytes(files.map((f) => f.file), { size: size.value, orient: orient.value, margin: +margin.value, scan: look.input.checked, say });
    download(bytes, scan ? 'scan.pdf' : 'images.pdf');
    return `Done: ${files.length} page${files.length > 1 ? 's' : ''}, ${fmtSize(bytes.length)}.`;
  }));
  const ws = $('div', { style: 'display:none' });
  const holder = $('div'); ws.append(holder);
  const w = workspace(holder);
  const accept = 'image/jpeg,image/png,image/webp,image/gif,image/bmp';
  const addFiles = (fs) => { files.push(...fs.map((file) => ({ file, url: URL.createObjectURL(file) }))); list.redraw(); };
  const zone = dropzone({ accept, multiple: true, label: scan ? 'Take a photo' : 'Select photos', capture: scan ? 'environment' : null, onFiles: addFiles });
  const list = fileList(files, () => { ws.style.display = files.length ? '' : 'none'; zone.style.display = files.length ? 'none' : ''; }, true);
  const add = dropzone({ accept, multiple: true, label: scan ? 'Take another photo' : 'Add more photos', capture: scan ? 'environment' : null, onFiles: addFiles });
  add.classList.add('slim');
  w.main.append($('div', { class: 'card' }, list), add);
  w.side.append(group(field('Page size', size), field('Orientation', orient), field('Margin', margin), look), btn, status);
  body.append(zone, ws);
}

function textToPdf(body) {
  const area = $('textarea', { class: 'write', placeholder: 'Type or paste your text here…', 'aria-label': 'Text' });
  const size = sel([[10, '10'], [11, '11'], [12, '12'], [14, '14'], [16, '16']], 12);
  const font = sel([['Helvetica', 'Sans (Helvetica)'], ['TimesRoman', 'Serif (Times)'], ['Courier', 'Mono (Courier)']], 'Helvetica');
  const page = sel([['a4', 'A4'], ['letter', 'US Letter']], 'a4');
  const status = statusBox();
  const btn = actionBtn('Make PDF', 'file-pdf', () => run(btn, status, async () => {
    const text = area.value.replace(/\r/g, '').replace(/\t/g, '    ');
    if (!text.trim()) throw new Error('Type or paste some text first.');
    const doc = await L().PDFDocument.create();
    const f = await doc.embedFont(L().StandardFonts[font.value]);
    const sz = +size.value, lh = sz * 1.4, m = 56;
    const [W, H] = SIZES[page.value];
    const latin = canEncode(f, text);
    const mctx = $('canvas').getContext('2d'); mctx.font = `${sz * 4}px sans-serif`;
    const width = (s) => latin ? f.widthOfTextAtSize(s, sz) : mctx.measureText(s).width / 4;
    const lines = [];
    for (const para of text.split('\n')) {
      if (!para) { lines.push(''); continue; }
      let line = '';
      for (const w of para.split(/(\s+)/)) {
        if (width(line + w) > W - 2 * m && line.trim()) { lines.push(line.trimEnd()); line = w.trimStart(); }
        else line += w;
      }
      lines.push(line);
    }
    let p = null, y = 0;
    for (const line of lines) {
      if (!p || y < m) { p = doc.addPage([W, H]); y = H - m - sz; }
      if (line) {
        if (latin) p.drawText(line, { x: m, y, size: sz, font: f, color: L().rgb(0.1, 0.1, 0.12) });
        else { const r = await textPng(line, sz, '#1a1a1f', 'sans-serif'); p.drawImage(await doc.embedPng(r.bytes), { x: m - 2, y: y - sz * 0.25, width: r.w, height: r.h }); }
      }
      y -= lh;
    }
    download(await doc.save(), 'text.pdf');
    return `Done: ${doc.getPageCount()} page${doc.getPageCount() > 1 ? 's' : ''}.`;
  }));
  const holder = $('div'); body.append(holder);
  const w = workspace(holder);
  w.main.append(area);
  w.side.append(group(field('Font', font), field('Size', size), field('Page size', page)), btn, status);
}

function pdfToImages(body) {
  singlePdf(body, ({ side, pdf, name }) => {
    const fmt = sel([['jpg', 'JPG (smaller)'], ['png', 'PNG (sharpest)']], 'jpg');
    const dpi = sel([['72', 'Screen (72 DPI)'], ['150', 'Standard (150 DPI)'], ['300', 'Print (300 DPI)']], '150');
    const ranges = txt('', 'All pages, or e.g. 1-3, 7');
    const status = statusBox();
    const btn = actionBtn('Convert to images', 'images', () => run(btn, status, async (say) => {
      const list = ranges.value.trim() ? parseRanges(ranges.value, pdf.numPages).flat() : [...Array(pdf.numPages).keys()];
      const outs = [];
      for (const [k, i] of list.entries()) {
        say(`Saving page ${i + 1} (${k + 1} of ${list.length})…`);
        const { canvas } = await renderPage(pdf, i + 1, { scale: +dpi.value / 72 });
        outs.push({ name: `${name}-page-${i + 1}.${fmt.value}`, bytes: await blobBytes(await canvasBlob(canvas, fmt.value === 'png' ? 'image/png' : 'image/jpeg', 0.9)) });
        canvas.width = canvas.height = 0;
      }
      downloadMany(outs, `${name}-images.zip`);
      return `Done: ${outs.length} image${outs.length > 1 ? 's in one .zip' : ''}.`;
    }));
    side.append(group(field('Format', fmt), field('Quality', dpi), field('Pages', ranges)), btn, status);
  });
}

function pdfToText(body) {
  singlePdf(body, async ({ main, side, pdf, name }) => {
    const area = $('textarea', { class: 'write', readonly: true, 'aria-label': 'Text from the PDF' });
    const status = statusBox();
    const dl = actionBtn('Download .txt', 'download-simple', () => download(new Blob([area.value], { type: 'text/plain;charset=utf-8' }), `${name}.txt`));
    const copy = $('button', { class: 'btn ghost wide', onclick: async () => { await navigator.clipboard.writeText(area.value); cheer('copy'); status.set('ok', 'Copied.'); } }, 'Copy all');
    main.append(area); side.append(dl, copy, status);
    let out = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      status.set('info', `Reading page ${i} of ${pdf.numPages}…`);
      const tc = await (await pdf.getPage(i)).getTextContent();
      let s = '';
      for (const it of tc.items) { s += it.str || ''; if (it.hasEOL) s += '\n'; }
      out += (pdf.numPages > 1 ? `--- Page ${i} ---\n` : '') + s.trim() + '\n\n';
    }
    area.value = out.trim();
    if (!out.replace(/--- Page \d+ ---/g, '').trim()) status.set('err', 'No text found. This PDF is probably a scan (pictures of pages), so there is no text inside to copy.');
    else status.set('ok', `Read ${pdf.numPages} page${pdf.numPages > 1 ? 's' : ''}.`);
  }, { preview: false });
}

/* ---------- Edit ---------- */
function pageNumbers(body) {
  singlePdf(body, ({ side, name, ...ctx }) => {
    const pos = sel([['bc', 'Bottom centre'], ['br', 'Bottom right'], ['bl', 'Bottom left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['tl', 'Top left']], 'bc');
    const style = sel([['{n}', '1'], ['Page {n}', 'Page 1'], ['Page {n} of {total}', 'Page 1 of 9'], ['{n} / {total}', '1 / 9']], '{n}');
    const start = num(1, 0, 99999);
    const size = num(11, 6, 48);
    const color = $('input', { type: 'color', value: '#222222' });
    const skip = check('Skip the first page (cover)');
    const status = statusBox();
    const btn = actionBtn('Add page numbers', 'list-numbers', () => run(btn, status, async () => {
      const doc = await loadLib(ctx);
      const font = await doc.embedFont(L().StandardFonts.Helvetica);
      const pages = doc.getPages();
      const first = skip.input.checked ? 1 : 0;
      const total = pages.length - first + (+start.value) - 1;
      const sz = +size.value, col = hexRgb(color.value), m = 28;
      pages.forEach((p, i) => {
        if (i < first) return;
        const label = style.value.replace('{n}', i - first + (+start.value)).replace('{total}', total);
        const box = p.getCropBox();
        const w = font.widthOfTextAtSize(label, sz);
        const x = box.x + (pos.value[1] === 'c' ? (box.width - w) / 2 : pos.value[1] === 'r' ? box.width - m - w : m);
        const y = box.y + (pos.value[0] === 'b' ? m - sz / 2 : box.height - m - sz / 2);
        p.drawText(label, { x, y, size: sz, font, color: col });
      });
      download(await doc.save(), `${name}-numbered.pdf`);
    }));
    side.append(group(field('Position', pos), field('Style', style), $('div', { class: 'two' }, field('First number', start), field('Size', size)), field('Colour', color), skip), btn, status);
  });
}

function watermark(body) {
  singlePdf(body, ({ side, pdf, name, ...ctx }) => {
    const text = txt('CONFIDENTIAL');
    const size = num(60, 8, 200);
    const opacity = sel([['0.12', 'Very light'], ['0.22', 'Light'], ['0.4', 'Medium'], ['0.7', 'Strong']], '0.22');
    const angle = sel([['45', 'Diagonal'], ['0', 'Straight']], '45');
    const color = $('input', { type: 'color', value: '#c81e1e' });
    const ranges = txt('', 'All pages, or e.g. 1-3');
    const status = statusBox();
    const btn = actionBtn('Add watermark', 'drop', () => run(btn, status, async () => {
      const t = text.value.trim();
      if (!t) throw new Error('Type the watermark text.');
      const doc = await loadLib(ctx);
      const font = await doc.embedFont(L().StandardFonts.HelveticaBold);
      const sz = +size.value, op = +opacity.value, a = +angle.value * Math.PI / 180;
      const only = ranges.value.trim() ? new Set(parseRanges(ranges.value, pdf.numPages).flat()) : null;
      let img = null, iw, ih;
      if (!canEncode(font, t)) { const r = await textPng(t, sz, color.value, 'Helvetica, Arial, sans-serif', 'bold'); img = await doc.embedPng(r.bytes); iw = r.w; ih = r.h; }
      else { iw = font.widthOfTextAtSize(t, sz); ih = sz * 0.72; }
      doc.getPages().forEach((p, i) => {
        if (only && !only.has(i)) return;
        const box = p.getCropBox();
        const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
        const x = cx - (iw / 2) * Math.cos(a) + (ih / 2) * Math.sin(a);
        const y = cy - (iw / 2) * Math.sin(a) - (ih / 2) * Math.cos(a);
        const rot = L().degrees(+angle.value);
        if (img) p.drawImage(img, { x, y, width: iw, height: ih, rotate: rot, opacity: op });
        else p.drawText(t, { x, y, size: sz, font, color: hexRgb(color.value), rotate: rot, opacity: op });
      });
      download(await doc.save(), `${name}-watermarked.pdf`);
    }));
    side.append(group(field('Text', text), $('div', { class: 'two' }, field('Size', size), field('Colour', color)), field('Strength', opacity), field('Angle', angle), field('Pages', ranges)), btn, status);
  });
}

function crop(body) {
  singlePdf(body, async ({ main, side, pdf, name, ...ctx }) => {
    const v = { t: num(10, 0, 200), r: num(10, 0, 200), b: num(10, 0, 200), l: num(10, 0, 200) };
    const ranges = txt('', 'All pages, or e.g. 2-4');
    const { canvas, base } = await renderPage(pdf, 1, { width: 420 });
    const keep = $('div', { class: 'keep' });
    const pv = $('div', { class: 'croppv' }, canvas, keep);
    main.append($('p', { class: 'hint' }, 'Page 1 preview. The blue box is what stays.'), pv);
    const upd = () => {
      const k = 100 / base.width, kh = 100 / base.height;
      Object.assign(keep.style, { left: (+v.l.value * MM * k) + '%', right: (+v.r.value * MM * k) + '%', top: (+v.t.value * MM * kh) + '%', bottom: (+v.b.value * MM * kh) + '%' });
    };
    Object.values(v).forEach((i) => i.addEventListener('input', upd)); upd();
    const status = statusBox();
    const btn = actionBtn('Crop PDF', 'crop', () => run(btn, status, async () => {
      const doc = await loadLib(ctx);
      const only = ranges.value.trim() ? new Set(parseRanges(ranges.value, pdf.numPages).flat()) : null;
      const [t, r, b, l] = [v.t, v.r, v.b, v.l].map((i) => Math.max(0, +i.value || 0) * MM);
      doc.getPages().forEach((p, i) => {
        if (only && !only.has(i)) return;
        const box = p.getCropBox();
        const w = box.width - l - r, h = box.height - t - b;
        if (w < 20 || h < 20) throw new Error(`Those margins leave nothing of page ${i + 1}. Use smaller numbers.`);
        p.setCropBox(box.x + l, box.y + b, w, h);
        p.setMediaBox(box.x + l, box.y + b, w, h);
      });
      download(await doc.save(), `${name}-cropped.pdf`);
    }));
    side.append(group($('p', { class: 'hint' }, 'Cut from each edge, in millimetres.'), $('div', { class: 'two' }, field('Top', v.t), field('Bottom', v.b)), $('div', { class: 'two' }, field('Left', v.l), field('Right', v.r)), field('Pages', ranges)), btn, status);
  }, { preview: false });
}

function resize(body) {
  singlePdf(body, ({ side, name, ...ctx }) => {
    const size = sel([['a4', 'A4'], ['letter', 'US Letter'], ['legal', 'US Legal'], ['a3', 'A3'], ['a5', 'A5']], 'a4');
    const status = statusBox();
    const btn = actionBtn('Resize pages', 'arrows-out', () => run(btn, status, async (say) => {
      const src = await loadLib(ctx);
      const doc = await L().PDFDocument.create();
      const idx = src.getPageIndices();
      const emb = await doc.embedPdf(src, idx);
      emb.forEach((e, i) => {
        say(`Page ${i + 1} of ${idx.length}…`);
        let [W, H] = SIZES[size.value];
        if (e.width > e.height) [W, H] = [H, W];
        const s = Math.min(W / e.width, H / e.height);
        const p = doc.addPage([W, H]);
        p.drawPage(e, { x: (W - e.width * s) / 2, y: (H - e.height * s) / 2, width: e.width * s, height: e.height * s });
        const rot = src.getPage(i).getRotation().angle;
        if (rot) p.setRotation(L().degrees(rot));
      });
      download(await doc.save(), `${name}-${size.value}.pdf`);
    }));
    side.append(group(field('New page size', size), $('p', { class: 'hint' }, 'Each page is scaled to fit, keeping its shape. Landscape pages stay landscape.')), btn, status);
  });
}

function fillForms(body) {
  singlePdf(body, async ({ main, side, name, ...ctx }) => {
    const doc = await loadLib(ctx);
    const form = doc.getForm();
    const P = L();
    const rows = [];
    for (const f of form.getFields()) {
      const label = f.getName().replace(/[._]/g, ' ');
      let input, apply;
      if (f instanceof P.PDFTextField) { input = $('input', { type: 'text', value: f.getText() || '' }); apply = (g) => g.setText(input.value); }
      else if (f instanceof P.PDFCheckBox) { input = $('input', { type: 'checkbox', checked: f.isChecked() || null }); apply = (g) => input.checked ? g.check() : g.uncheck(); }
      else if (f instanceof P.PDFDropdown || f instanceof P.PDFOptionList) { input = sel([['', '(none)'], ...f.getOptions().map((o) => [o, o])], f.getSelected()[0] || ''); apply = (g) => input.value ? g.select(input.value) : g.clear(); }
      else if (f instanceof P.PDFRadioGroup) { input = sel([['', '(none)'], ...f.getOptions().map((o) => [o, o])], f.getSelected() || ''); apply = (g) => input.value ? g.select(input.value) : g.clear(); }
      else continue;
      rows.push({ name: f.getName(), apply });
      main.append(input.type === 'checkbox' ? $('label', { class: 'c formrow' }, input, $('span', {}, label)) : field(label, input, 'f formrow'));
    }
    const status = statusBox();
    if (!rows.length) {
      status.set('err', 'This PDF has no fillable fields. Use Edit PDF or Sign PDF to type on it instead.');
      side.append(status); return;
    }
    main.prepend($('p', { class: 'hint' }, `${rows.length} field${rows.length > 1 ? 's' : ''} found.`));
    const flat = check('Lock the answers (flatten)');
    const btn = actionBtn('Save filled PDF', 'download-simple', () => run(btn, status, async () => {
      const d = await loadLib(ctx);
      const fm = d.getForm();
      for (const r of rows) r.apply(fm.getField(r.name));
      if (flat.input.checked) fm.flatten();
      download(await d.save(), `${name}-filled.pdf`);
    }));
    side.append(group(flat), btn, status);
  }, { preview: false });
}

function flatten(body) {
  singlePdf(body, ({ side, name, ...ctx }) => {
    const status = statusBox();
    const btn = actionBtn('Flatten PDF', 'stack-simple', () => run(btn, status, async () => {
      const d = await loadLib(ctx);
      const n = d.getForm().getFields().length;
      if (!n) throw new Error('This PDF has no form fields to flatten.');
      d.getForm().flatten();
      download(await d.save(), `${name}-flat.pdf`);
      return `Done: ${n} field${n > 1 ? 's' : ''} locked into the page.`;
    }));
    side.append(group($('p', { class: 'hint' }, 'Form answers become part of the page, so nobody can edit them.')), btn, status);
  });
}

function metadata(body) {
  singlePdf(body, async ({ side, name, ...ctx }) => {
    const doc = await loadLib(ctx);
    const f = { title: txt(doc.getTitle() || ''), author: txt(doc.getAuthor() || ''), subject: txt(doc.getSubject() || ''), keywords: txt(doc.getKeywords() || '', 'comma, separated'), creator: txt(doc.getCreator() || ''), producer: txt(doc.getProducer() || '') };
    const status = statusBox();
    const save = actionBtn('Save PDF', 'download-simple', () => run(save, status, async () => {
      const d = await loadLib(ctx);
      d.setTitle(f.title.value); d.setAuthor(f.author.value); d.setSubject(f.subject.value);
      d.setKeywords(f.keywords.value.split(',').map((s) => s.trim()).filter(Boolean));
      d.setCreator(f.creator.value); d.setProducer(f.producer.value); d.setModificationDate(new Date());
      download(await d.save(), `${name}.pdf`);
    }));
    const wipe = $('button', { class: 'btn ghost wide', onclick: () => run(wipe, status, async () => {
      const d = await loadLib(ctx);
      d.setTitle(''); d.setAuthor(''); d.setSubject(''); d.setKeywords([]); d.setCreator(''); d.setProducer('');
      d.setCreationDate(new Date(0)); d.setModificationDate(new Date(0));
      download(await d.save(), `${name}-clean.pdf`);
      return 'Done: title, author, subject, keywords, app names and dates were wiped.';
    }) }, 'Wipe everything');
    side.append(group(field('Title', f.title), field('Author', f.author), field('Subject', f.subject), field('Keywords', f.keywords), field('Made with', f.creator), field('Producer', f.producer)), save, wipe, status);
  });
}

/* ---------- Security ---------- */
function protect(body) {
  singlePdf(body, ({ side, name, ...ctx }) => {
    const pw = $('input', { type: 'password', autocomplete: 'new-password' });
    const pw2 = $('input', { type: 'password', autocomplete: 'new-password' });
    const print = check('Allow printing', true), copy = check('Allow copying text', false), edit = check('Allow editing', false);
    const status = statusBox();
    const btn = actionBtn('Protect PDF', 'lock', () => run(btn, status, async () => {
      if (pw.value.length < 4) throw new Error('Use a password of at least 4 characters.');
      if (pw.value !== pw2.value) throw new Error('The two passwords are not the same.');
      const d = await loadLib(ctx);
      d.encrypt({ userPassword: pw.value, ownerPassword: pw.value + ':owner:' + crypto.randomUUID(), permissions: { printing: print.input.checked ? 'highResolution' : false, copying: copy.input.checked, modifying: edit.input.checked, annotating: edit.input.checked, fillingForms: true } });
      download(await d.save(), `${name}-protected.pdf`);
      return 'Done. Anyone opening this PDF now needs the password. Keep it safe: it cannot be recovered.';
    }));
    side.append(group(field('Password', pw), field('Type it again', pw2), print, copy, edit), btn, status);
  });
}

function unlock(body) {
  singlePdf(body, ({ side, name, ...ctx }) => {
    const status = statusBox();
    const btn = actionBtn('Unlock PDF', 'lock-open', () => run(btn, status, async () => {
      const d = await loadLib(ctx);
      download(await d.save(), `${name}-unlocked.pdf`);
      return ctx.password ? 'Done: the new copy opens without a password.' : 'Done: the new copy has no password or copy and print limits.';
    }));
    side.append(group($('p', { class: 'hint' }, 'Only for PDFs you have the right to open. If it asks for a password, you need to know it.')), btn, status);
  });
}

/* ---------- Editor: Sign, Edit and Redact share one page canvas ---------- */
const EDIT_TOOLS = {
  sign: [['sig', 'signature', 'Signature'], ['text', 'text-t', 'Text'], ['date', 'calendar-blank', 'Date'], ['tick', 'check', 'Tick'], ['cross', 'x', 'Cross']],
  edit: [['text', 'text-t', 'Text'], ['image', 'image', 'Picture'], ['highlight', 'highlighter', 'Highlight'], ['whiteout', 'eraser', 'White-out'], ['rect', 'rectangle', 'Box'], ['sig', 'signature', 'Signature']],
  redact: [['redact', 'rectangle', 'Black-out box']],
};
function editor(body, kind) {
  singlePdf(body, async ({ main, side, pdf, name, ...ctx }) => {
    const items = [];
    let mode = null, sigPng = null, imgPick = null, active = null;
    const size = sel([[9, '9'], [11, '11'], [12, '12'], [14, '14'], [18, '18'], [24, '24'], [32, '32']], 12);
    const color = $('input', { type: 'color', value: '#111111', 'aria-label': 'Colour' });
    const hint = $('p', { class: 'hint' });
    const status = statusBox();
    const modeBtns = {};
    const setHint = () => { hint.textContent = mode ? 'Click on the page where it should go. Drag the round handle to move it.' : kind === 'redact' ? 'Pick Black-out box, then click on what to hide. Drag the corner to resize.' : 'Pick a tool, then click on the page.'; };
    const setMode = (m) => {
      mode = mode === m ? null : m;
      for (const [k, b] of Object.entries(modeBtns)) { b.classList.toggle('on', k === mode); b.setAttribute('aria-pressed', String(k === mode)); }
      main.querySelectorAll('.pg').forEach((p) => p.classList.toggle('placing', !!mode));
      setHint();
    };
    const picker = $('input', { type: 'file', accept: 'image/*', class: 'vh' });
    picker.addEventListener('change', async () => {
      const f = picker.files[0]; picker.value = '';
      if (!f) return;
      const bmp = await createImageBitmap(f); const c = $('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
      const blob = await canvasBlob(c, 'image/png');
      imgPick = { bytes: await blobBytes(blob), w: bmp.width, h: bmp.height, url: URL.createObjectURL(blob) };
      if (mode !== 'image') setMode('image');
    });
    const tools = $('div', { class: 'tools' });
    for (const [k, ic, label] of EDIT_TOOLS[kind]) {
      modeBtns[k] = $('button', { class: 'tool-b', 'aria-pressed': 'false', onclick: async () => {
        if (k === 'sig' && !sigPng) { sigPng = await signatureModal(); if (!sigPng) return; }
        if (k === 'image') { picker.click(); return; }
        setMode(k);
      } }, icon(ic, 20), $('span', {}, label));
      tools.append(modeBtns[k]);
    }
    const saveBtn = actionBtn(kind === 'sign' ? 'Save signed PDF' : kind === 'redact' ? 'Redact and save' : 'Save PDF', 'download-simple', () => run(saveBtn, status, () => save()));
    side.append(group($('span', { class: 'lab' }, 'Add'), tools, picker,
      kind !== 'redact' ? $('div', { class: 'two' }, field('Text size', size), field('Colour', color)) : null,
      kind !== 'redact' ? $('button', { class: 'btn ghost sm', onclick: async () => { const s = await signatureModal(); if (s) { sigPng = s; if (mode !== 'sig') setMode('sig'); } } }, 'New signature') : null,
      hint), saveBtn, status);
    if (kind === 'redact') side.insertBefore($('div', { class: 'status show info' }, icon('shield-check', 18), $('span', {}, 'Pages with black-out boxes are rebuilt as pictures, so the hidden text is really gone, not just covered.')), saveBtn);
    setHint();

    const pagesEl = $('div', { class: 'pages' });
    main.append(pagesEl);
    const avail = Math.min(900, (main.clientWidth || 800) - 4);
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const s = Math.min(1.6, Math.max(0.4, avail / base.width));
      const { canvas } = await renderPage(pdf, i, { scale: s * Math.min(2, window.devicePixelRatio || 1) });
      const pg = $('div', { class: 'pg', style: `width:${base.width * s}px;aspect-ratio:${base.width}/${base.height}` }, canvas);
      const view = { pg, s, page: i - 1, vp1: base };
      pg.addEventListener('click', (e) => {
        if (!mode || e.target.closest('.it')) return;
        const r = pg.getBoundingClientRect();
        const k = r.width / (base.width * s);
        place(view, (e.clientX - r.left) / k, (e.clientY - r.top) / k);
      });
      pagesEl.append(pg);
    }

    const BOX = { highlight: 'rgba(255,214,10,.42)', whiteout: '#ffffff', rect: 'transparent', redact: '#000000' };
    function place(view, x, y) {
      const fs = +size.value * view.s;
      const it = { view, type: mode, x, y, color: color.value, size: +size.value };
      const el = $('div', { class: 'it' }); it.el = el;
      if (mode === 'sig' || mode === 'image') {
        const src = mode === 'sig' ? sigPng : imgPick;
        it.png = src; const w = (mode === 'sig' ? 150 : 200) * view.s, h = w * src.h / src.w;
        Object.assign(it, { w, h, x: x - w / 2, y: y - h / 2 });
        el.append($('img', { src: src.url, alt: '' }));
      } else if (BOX[mode] !== undefined) {
        const w = (mode === 'redact' ? 140 : 160) * view.s, h = (mode === 'highlight' ? 16 : 30) * view.s;
        Object.assign(it, { w, h, x: x - w / 2, y: y - h / 2 });
        el.classList.add('box');
        el.style.background = BOX[mode];
        if (mode === 'rect') el.style.border = `2px solid ${it.color}`;
        if (mode === 'whiteout') el.style.boxShadow = 'inset 0 0 0 1px rgba(0,0,0,.08)';
      } else {
        const t = mode === 'date' ? new Date().toLocaleDateString() : mode === 'tick' ? '✓' : mode === 'cross' ? '✕' : 'Type here';
        const span = $('span', { class: 'tx', contenteditable: mode === 'text' || mode === 'date' ? 'plaintext-only' : 'false', spellcheck: 'false', style: `font-size:${fs}px;color:${it.color}` }, t);
        el.append(span); it.span = span;
        it.y = y - fs * 0.6; it.x = x - 2;
      }
      if (it.w) el.append($('span', { class: 'rs', title: 'Drag to resize' }, icon('arrows-out', 12)));
      el.append($('button', { class: 'x', title: 'Remove', 'aria-label': 'Remove', onclick: (e) => { e.stopPropagation(); el.remove(); items.splice(items.indexOf(it), 1); } }, icon('x', 12)),
        $('span', { class: 'mv', title: 'Drag to move' }, icon('arrows-out', 12)));
      position(it); drag(it);
      view.pg.append(el);
      items.push(it);
      if (it.type === 'text') { it.span.focus(); document.getSelection().selectAllChildren(it.span); }
      if (!['sig', 'redact', 'highlight', 'whiteout'].includes(mode)) setMode(mode); // one per click for text-like items
    }
    function position(it) {
      const k = it.view.pg.getBoundingClientRect().width / (it.view.vp1.width * it.view.s) || 1;
      Object.assign(it.el.style, { left: it.x * k + 'px', top: it.y * k + 'px' });
      if (it.w) Object.assign(it.el.style, { width: it.w * k + 'px', height: it.h * k + 'px' });
    }
    function drag(it) {
      const start = (e, what) => {
        e.preventDefault(); e.stopPropagation();
        const k = it.view.pg.getBoundingClientRect().width / (it.view.vp1.width * it.view.s) || 1;
        const sx = e.clientX, sy = e.clientY, ox = it.x, oy = it.y, ow = it.w, oh = it.h;
        if (active) active.el.classList.remove('act'); active = it; it.el.classList.add('act');
        const keepRatio = it.type === 'sig' || it.type === 'image';
        const mv = (ev) => {
          const dx = (ev.clientX - sx) / k, dy = (ev.clientY - sy) / k;
          if (what === 'move') { it.x = ox + dx; it.y = oy + dy; }
          else { it.w = Math.max(12, ow + dx); it.h = keepRatio ? it.w * oh / ow : Math.max(8, oh + dy); }
          position(it);
        };
        const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
        addEventListener('pointermove', mv); addEventListener('pointerup', up);
      };
      it.el.querySelector('.mv').addEventListener('pointerdown', (e) => start(e, 'move'));
      it.el.querySelector('.rs')?.addEventListener('pointerdown', (e) => start(e, 'resize'));
      if (!it.span || it.type === 'tick' || it.type === 'cross') it.el.addEventListener('pointerdown', (e) => { if (!e.target.closest('button,.rs,.mv')) start(e, 'move'); });
    }
    addEventListener('resize', () => items.forEach(position));

    async function save() {
      if (!items.length) throw new Error(kind === 'redact' ? 'Add at least one black-out box first.' : 'Add something to the page first.');
      const doc = await loadLib(ctx);
      const font = await doc.embedFont(L().StandardFonts.Helvetica);
      const sym = await doc.embedFont(L().StandardFonts.ZapfDingbats);
      const cache = new Map();
      const redactPages = new Map();
      for (const it of items) {
        const page = doc.getPage(it.view.page);
        const box = page.getCropBox();
        const s = it.view.s, H = it.view.vp1.height;
        const toPdf = (px, py) => [box.x + px / s, box.y + H - py / s];
        if (it.type === 'redact') { if (!redactPages.has(it.view.page)) redactPages.set(it.view.page, []); redactPages.get(it.view.page).push(it); continue; }
        if (it.png) {
          let img = cache.get(it.png);
          if (!img) { img = await doc.embedPng(it.png.bytes); cache.set(it.png, img); }
          const [x, y] = toPdf(it.x, it.y + it.h);
          page.drawImage(img, { x, y, width: it.w / s, height: it.h / s });
          continue;
        }
        if (BOX[it.type] !== undefined) {
          const [x, y] = toPdf(it.x, it.y + it.h);
          const o = { x, y, width: it.w / s, height: it.h / s };
          if (it.type === 'highlight') page.drawRectangle({ ...o, color: L().rgb(1, 0.84, 0.04), opacity: 0.42 });
          else if (it.type === 'whiteout') page.drawRectangle({ ...o, color: L().rgb(1, 1, 1) });
          else page.drawRectangle({ ...o, borderColor: hexRgb(it.color), borderWidth: 2 / s });
          continue;
        }
        const sz = it.size, col = hexRgb(it.color);
        const text = it.span.innerText.replace(/\n$/, '');
        if (!text.trim()) continue;
        const [x, top] = toPdf(it.x + 1, it.y + 1);
        if (it.type === 'tick' || it.type === 'cross') { page.drawText(it.type === 'tick' ? '✔' : '✘', { x, y: top - sz * 0.85, size: sz, font: sym, color: col }); continue; }
        if (canEncode(font, text)) text.split('\n').forEach((line, i) => page.drawText(line, { x, y: top - sz * 0.1 - font.heightAtSize(sz, { descender: false }) - i * sz * 1.2, size: sz, font, color: col }));
        else { const r = await textPng(text, sz, it.color); page.drawImage(await doc.embedPng(r.bytes), { x, y: top - r.h, width: r.w, height: r.h }); }
      }
      if (!redactPages.size) { download(await doc.save(), `${name}-${kind === 'sign' ? 'signed' : 'edited'}.pdf`); return; }
      // true redaction: rebuild those pages as pictures with the boxes burned in
      const out = await L().PDFDocument.create();
      for (let i = 0; i < doc.getPageCount(); i++) {
        const boxes = redactPages.get(i);
        if (!boxes) { const [p] = await out.copyPages(doc, [i]); out.addPage(p); continue; }
        const dpi = 200 / 72;
        const { canvas, base } = await renderPage(pdf, i + 1, { scale: dpi });
        const c2 = canvas.getContext('2d'); c2.fillStyle = '#000';
        for (const b of boxes) c2.fillRect(b.x / b.view.s * dpi, b.y / b.view.s * dpi, b.w / b.view.s * dpi, b.h / b.view.s * dpi);
        const jpg = await out.embedJpg(await blobBytes(await canvasBlob(canvas, 'image/jpeg', 0.9)));
        out.addPage([base.width, base.height]).drawImage(jpg, { x: 0, y: 0, width: base.width, height: base.height });
      }
      out.setTitle(''); out.setAuthor(''); out.setSubject(''); out.setKeywords([]);
      download(await out.save(), `${name}-redacted.pdf`);
      return `Done: ${redactPages.size} page${redactPages.size > 1 ? 's' : ''} redacted for good. Check the result before you share it.`;
    }
  }, { preview: false });
}

function signatureModal() {
  return new Promise((resolve) => {
    let tab = 'draw';
    const pad = $('canvas', { class: 'pad' });
    const typed = txt('', 'Type your name');
    const style = sel([['"Segoe Script","Brush Script MT","Snell Roundhand",cursive', 'Script'], ['Georgia,serif', 'Classic'], ['Helvetica,Arial,sans-serif', 'Plain']], '');
    const typeBox = $('div', { style: 'display:none' }, $('div', { class: 'two' }, field('Your name', typed), field('Style', style)));
    const seg = $('div', { class: 'seg', role: 'tablist' });
    const tb = (k, l) => $('button', { class: k === tab ? 'on' : '', role: 'tab', onclick: () => { tab = k; pad.style.display = k === 'draw' ? '' : 'none'; typeBox.style.display = k === 'type' ? '' : 'none'; [...seg.children].forEach((b, i) => b.className = (i === 0) === (k === 'draw') ? 'on' : ''); } }, l);
    seg.append(tb('draw', 'Draw'), tb('type', 'Type'));
    let drawn = false;
    const close = (v) => { m.remove(); resolve(v); };
    const m = $('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Create signature' },
      $('div', { class: 'sheet' }, $('h3', {}, 'Your signature'), seg, pad, typeBox,
        $('p', { class: 'hint' }, 'It stays on this device and only goes into the PDF you save.'),
        $('div', { class: 'row end' },
          $('button', { class: 'btn ghost', onclick: () => { const c = pad.getContext('2d'); c.clearRect(0, 0, pad.width, pad.height); drawn = false; } }, 'Clear'),
          $('button', { class: 'btn ghost', onclick: () => close(null) }, 'Cancel'),
          $('button', { class: 'btn', onclick: async () => {
            if (tab === 'draw') { if (!drawn) return alert('Draw your signature first.'); close(await trimToPng(pad)); }
            else { if (!typed.value.trim()) return alert('Type your name first.'); const r = await textPng(typed.value.trim(), 40, '#10204a', style.value); close({ ...r, url: URL.createObjectURL(new Blob([r.bytes], { type: 'image/png' })) }); }
          } }, 'Use signature'))));
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(null); });
    document.body.append(m);
    const dpr = window.devicePixelRatio || 1;
    pad.width = pad.clientWidth * dpr; pad.height = pad.clientHeight * dpr;
    const ctx = pad.getContext('2d');
    ctx.scale(dpr, dpr); ctx.lineWidth = 2.6; ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = '#10204a';
    let last = null;
    pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); last = [e.offsetX, e.offsetY]; });
    pad.addEventListener('pointermove', (e) => {
      if (!last) return;
      ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(e.offsetX, e.offsetY); ctx.stroke();
      last = [e.offsetX, e.offsetY]; drawn = true;
    });
    pad.addEventListener('pointerup', () => { last = null; });
  });
}
async function trimToPng(c) {
  const ctx = c.getContext('2d');
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const p = 6, w = x1 - x0 + 2 * p, h = y1 - y0 + 2 * p;
  const out = $('canvas'); out.width = w; out.height = h;
  out.getContext('2d').drawImage(c, x0 - p, y0 - p, w, h, 0, 0, w, h);
  const blob = await canvasBlob(out, 'image/png');
  return { bytes: await blobBytes(blob), w, h, url: URL.createObjectURL(blob) };
}

/* ================= pages ================= */
/** Home page opponents: second headline line, and the tool that beats it. One is picked at random per visit. */
const FIGHTS = [['locked PDF', 'unlock'], ['40 MB PDF', 'compress'], ['sideways scan', 'rotate'], ['giant photo', 'compress-image'], ['loose pages', 'merge'], ['unsigned form', 'sign'], ['blank invoice', 'invoice'], ['broken PDF', 'repair'], ['mystery ZIP', 'open-zip'], ['90-page PDF', 'split']];
const CHAMP = `<circle cx="160" cy="176" r="158" fill="#3ddc97"/><g stroke="#17104d" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">
<path class="cape" fill="#1c9ef0" d="M92 118C60 170 44 240 22 300c40-8 60 10 92-2 36 12 60-10 94 2 26-10 50 6 84-2-26-60-40-130-68-180z"/>
<path fill="#fff" d="M126 286v30h-24c-8 0-10 14 0 14h46v-44zM176 286v44h46c10 0 8-14 0-14h-24v-30z"/>
<g class="arm"><path fill="none" stroke-width="37" d="M84 208C44 216 24 186 40 136"/><path fill="none" stroke="#ff5fa2" stroke-width="23" d="M84 208C44 216 24 186 40 136"/><circle cx="42" cy="118" r="23" fill="#ff5fa2"/><path fill="none" d="M34 110v14M46 108v14"/></g>
<path fill="none" stroke-width="37" d="M236 146c52-14 66 66-8 84"/><path fill="none" stroke="#ff5fa2" stroke-width="23" d="M236 146c52-14 66 66-8 84"/>
<path fill="#ff5fa2" d="M72 96h176l-14 166c-2 22-16 32-36 32h-76c-20 0-34-10-36-32z"/>
<ellipse cx="160" cy="96" rx="88" ry="22" fill="#fff"/><ellipse cx="160" cy="98" rx="70" ry="13" fill="#6b2f1a"/>
<path fill="#ffe23a" d="M160 176c-12-34-52-46-74-30 0 44 22 62 48 58-8 14-8 48 26 48s34-34 26-48c26 4 48-14 48-58-22-16-62-4-74 30z"/>
<path fill="#fff" d="M100 160c22-6 40 4 46 24-20 8-42 0-46-24zM220 160c-22-6-40 4-46 24 20 8 42 0 46-24z"/>
<circle cx="130" cy="176" r="5" fill="#17104d"/><circle cx="190" cy="176" r="5" fill="#17104d"/>
<path fill="#fff" d="M140 222h40c0 22-40 22-40 0z"/>
<path fill="#3ddc97" d="M160 124l6 12 13 2-9 9 2 13-12-6-12 6 2-13-9-9 13-2z" stroke-width="5"/>
<path fill="none" d="M132 62c-14-16 12-24 0-42M170 62c-14-16 12-24 0-42"/></g>`;
/** Poster setting: change the letter width first, then the size, until the line fills the measure. */
function fitLine(el, width) {
  const target = Math.min(width * 0.17, 200);
  el.style.fontSize = '100px';
  const at = (w) => { el.style.fontStretch = w + '%'; return el.offsetWidth * target / 100; };
  let lo = 50, hi = 150;
  for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; if (at(mid) < width) lo = mid; else hi = mid; }
  el.style.fontSize = Math.min(target * width / at(lo), target * 1.3) + 'px';
}
function fightPoster() {
  const [name, id] = FIGHTS[Math.floor(Math.random() * FIGHTS.length)];
  const l1 = $('span', { class: 'ln' }, 'You vs. the '), l2 = $('span', { class: 'ln' }, name), h1 = $('h1', {}, l1, l2);
  const champ = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  champ.setAttribute('viewBox', '-4 14 328 277'); champ.setAttribute('class', 'champ'); champ.setAttribute('aria-hidden', 'true'); champ.innerHTML = CHAMP;
  const fit = () => { const w = h1.clientWidth; if (w) { fitLine(l1, w); fitLine(l2, w); } };
  const ro = new ResizeObserver(fit); ro.observe(h1); onLeave(() => ro.disconnect());
  document.fonts?.load('900 100px Anybody').then(fit, () => {});
  return $('section', { class: 'hero' }, $('div', { class: 'wrap' },
    $('div', { class: 'pitch' }, h1,
      $('p', {}, `${TOOLS.length} free tools for PDFs, photos, sound, text and work. They run in your browser, so your files are never uploaded.`),
      $('a', { class: 'btn big', href: '#' + id }, `Win with ${TOOLS.find((t) => t.id === id).title}`)),
    champ));
}
function home(main) {
  let cat = 'all', q = '';
  const out = $('div', { class: 'secs' });
  const empty = $('p', { class: 'hint center none', style: 'display:none' }, 'No tool matches that. Try "merge", "resize", "invoice" or "password".');
  const PREVIEW = 8;
  const tiles = (list) => $('div', { class: 'grid' }, list.map((t) => $('a', { class: 'tile', href: '#' + t.id, 'data-cat': t.cat },
    $('span', { class: 'ti' }, icon(t.ic, 26)), $('h3', {}, t.title), $('p', {}, t.desc))));
  const section = (title, list, more, k) => $('section', { class: 'sec', 'data-cat': k }, $('div', { class: 'wrap' }, $('div', { class: 'sec-h' }, $('h2', { class: title.length < 6 ? 'short' : '' }, title), more), tiles(list)));
  const pick = (k) => { cat = k; [...seg.children].forEach((b) => { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }); draw(); };
  const draw = () => {
    const words = q.split(/\s+/).filter(Boolean);
    const hit = (t) => { const s = `${t.title} ${t.desc} ${t.tags || ''}`.toLowerCase(); return words.every((w) => s.includes(w)); };
    let secs;
    if (words.length) { // search looks everywhere, title matches first
      const list = TOOLS.filter(hit).sort((a, b) => b.title.toLowerCase().includes(words[0]) - a.title.toLowerCase().includes(words[0]));
      secs = list.length ? [section(`${list.length} tool${list.length > 1 ? 's' : ''} found`, list, null, 'search')] : [];
    } else if (cat === 'all') {
      secs = CATS.slice(1).map(([k, l]) => {
        let list = TOOLS.filter((t) => t.cat === k); const n = list.length;
        if (k === 'pdf') list = PDF_TOP.map((id) => list.find((t) => t.id === id));
        return section(l, list.slice(0, PREVIEW), n > PREVIEW ? $('button', { class: 'more-b', type: 'button', onclick: () => { pick(k); strip.scrollIntoView({ block: 'start' }); } }, `See all ${n}`) : null, k);
      });
    } else if (cat === 'pdf') secs = PDF_GROUPS.map(([g, l]) => section(l, TOOLS.filter((t) => t.group === g), null, 'pdf'));
    else secs = [section(CATS.find(([k]) => k === cat)[1], TOOLS.filter((t) => t.cat === cat), null, cat)];
    out.replaceChildren(...secs);
    empty.style.display = secs.length ? 'none' : '';
  };
  const seg = $('div', { class: 'seg cats', role: 'group', 'aria-label': 'Tool categories' }, CATS.map(([k, l]) => $('button', { type: 'button', 'data-k': k, 'data-cat': k, class: k === cat ? 'on' : '', 'aria-pressed': String(k === cat), onclick: () => { search.value = q = ''; pick(k); } }, l)));
  const search = $('input', { type: 'search', placeholder: `Search ${TOOLS.length} tools`, 'aria-label': 'Search tools', oninput: () => { q = search.value.trim().toLowerCase(); draw(); } });
  const strip = $('div', { class: 'strip-bar' }, $('div', { class: 'wrap bar' }, seg, $('label', { class: 'search' }, icon('magnifying-glass', 18), search)));
  main.append(
    fightPoster(), strip, out, empty,
    $('section', { class: 'rules' }, $('div', { class: 'wrap' },
      $('div', { class: 'lead' }, $('h2', {}, 'Your files never leave your device.'), $('p', {}, 'Many online tools upload your files to their servers. Here, every tool runs inside your browser, so passports, contracts and family photos stay with you.')),
      $('div', {}, $('h2', {}, 'No paid plan'), $('p', {}, 'No daily cap, no watermark and no account. Very large files depend on how much memory your device has.')),
      $('div', {}, $('h2', {}, 'Works offline'), $('p', {}, 'After your first visit, the tools keep working without internet.')))),
  );
  draw();
  document.title = `Coffee with Tools: ${TOOLS.length} free tools, no upload`;
}

function route() {
  const main = document.getElementById('main');
  for (const fn of leaving.splice(0)) try { fn(); } catch (e) { console.error(e); }
  main.replaceChildren();
  const id = location.hash.slice(1);
  const t = TOOLS.find((x) => x.id === id);
  document.body.dataset.cat = t ? t.cat : 'home';
  if (!t) { home(main); }
  else {
    const body = $('div', { class: 'tool-body' });
    main.append($('section', { class: 'tool wrap' },
      $('a', { class: 'back', href: '#' }, icon('arrow-left', 16), 'All tools'),
      $('header', { class: 'tool-h' }, $('span', { class: 'ti lg' }, icon(t.ic, 30)), $('div', {}, $('h1', {}, t.title), $('p', {}, t.desc))),
      body));
    document.title = `${t.title}: free, no upload | Coffee with Tools`;
    if (t.cat === 'pdf' || PDF_MAKERS.includes(t.id)) {
      if (!pdfjs || !window.PDFLib) body.append($('p', { class: 'hint center' }, 'Getting the tool ready…'));
      loadPdf().then(() => { if (body.isConnected) { body.replaceChildren(); t.run(body); } }, () => { if (body.isConnected) body.replaceChildren($('div', { class: 'status show err' }, icon('x', 18), $('span', {}, 'The tool could not load. Check your connection, then try again.'), $('button', { class: 'btn ghost sm', onclick: route }, 'Try again'))); });
    } else t.run(body);
  }
  main.classList.remove('enter'); void main.offsetWidth; main.classList.add('enter');
  main.focus({ preventScroll: true });
  scrollTo(0, 0);
}
addEventListener('hashchange', route);
route();

const mute = document.getElementById('sound');
const drawMute = () => { mute.setAttribute('aria-pressed', String(soundOn())); mute.title = soundOn() ? 'Finish sound is on' : 'Finish sound is off'; mute.replaceChildren(icon(soundOn() ? 'speaker-high' : 'speaker-slash', 22)); };
mute.addEventListener('click', () => { setSound(!soundOn()); drawMute(); cheer(); }); // turning it on plays it
drawMute();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
window.__pdfbench = { parseRanges, TOOLS, sniff };
