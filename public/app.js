import * as pdfjs from './vendor/pdf.min.mjs';
import { zipSync } from './vendor/fflate.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';
const L = () => window.PDFLib;

/* ---------- small helpers ---------- */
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
const fmtSize = (n) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
const baseName = (n) => n.replace(/\.[^.]+$/, '');
const readBuf = (f) => f.arrayBuffer();

function download(bytes, name, type = 'application/pdf') {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type });
  const url = URL.createObjectURL(blob);
  const a = $('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function downloadMany(files, zipName) {
  // files: [{name, bytes}]
  if (files.length === 1) return download(files[0].bytes, files[0].name, guessType(files[0].name));
  const map = {};
  const used = new Set();
  for (const f of files) {
    let n = f.name, i = 1;
    while (used.has(n)) n = f.name.replace(/(\.[^.]+)$/, `-${i++}$1`);
    used.add(n); map[n] = [f.bytes, { level: 0 }];
  }
  download(zipSync(map), zipName, 'application/zip');
}
const guessType = (n) => n.endsWith('.png') ? 'image/png' : n.endsWith('.jpg') ? 'image/jpeg' : n.endsWith('.txt') ? 'text/plain' : 'application/pdf';

function friendly(err) {
  const m = String(err && (err.message || err)) || 'Unknown error';
  if (/encrypt|password/i.test(m) || err?.name === 'PasswordException') return 'This PDF is password-protected. Open it in a PDF reader, remove the password, then try again.';
  if (/Invalid PDF|No PDF header|Failed to parse/i.test(m)) return 'This file does not look like a valid PDF.';
  return m;
}

async function loadLib(buf) {
  try { return await L().PDFDocument.load(buf, { updateMetadata: false }); }
  catch (e) {
    if (/encrypt/i.test(e.message)) throw new Error('password');
    throw e;
  }
}
const loadJs = (buf) => pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)), isEvalSupported: false }).promise;

async function renderPage(pdf, n, { width, scale } = {}) {
  const page = await pdf.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const s = scale || (width / base.width);
  const vp = page.getViewport({ scale: s });
  const canvas = $('canvas');
  canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, viewport: vp }).promise;
  return { canvas, vp, page };
}
const canvasBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));
const blobBytes = async (b) => new Uint8Array(await b.arrayBuffer());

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

/** Text that the built-in Helvetica can't encode (any non-Latin script) is drawn as an image instead. */
function canEncode(font, text) { try { font.encodeText(text); return true; } catch { return false; } }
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

/* ---------- shared UI pieces ---------- */
function dropzone({ accept, multiple, onFiles, title, small }) {
  const input = $('input', { type: 'file', accept, multiple: multiple || null });
  const zone = $('label', { class: 'drop' + (small ? ' small' : '') },
    input,
    $('strong', {}, title || (multiple ? 'Choose files or drop them here' : 'Choose a file or drop it here')),
    small ? null : $('span', {}, 'Files stay on your device. Nothing is uploaded.'));
  const take = (list) => {
    const ok = [...list].filter((f) => accepts(f, accept));
    if (ok.length) onFiles(multiple ? ok : [ok[0]]);
    else if (list.length) alert('That file type is not supported by this tool.');
  };
  input.addEventListener('change', () => { take(input.files); input.value = ''; });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); take(e.dataTransfer.files); });
  return zone;
}
function accepts(f, accept) {
  if (!accept) return true;
  return accept.split(',').some((a) => {
    a = a.trim();
    if (a.startsWith('.')) return f.name.toLowerCase().endsWith(a);
    if (a.endsWith('/*')) return f.type.startsWith(a.slice(0, -1));
    return f.type === a;
  });
}
function statusBox() {
  const el = $('div', { class: 'status', role: 'status', 'aria-live': 'polite' });
  el.set = (kind, msg) => { el.className = 'status show ' + kind; el.textContent = msg; };
  el.clear = () => { el.className = 'status'; el.textContent = ''; };
  return el;
}
async function run(btn, status, fn) {
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Working…';
  status.set('info', 'Working… large files can take a little while.');
  try {
    const msg = await fn((m) => status.set('info', m));
    status.set('ok', msg || 'Done. Your download has started.');
  } catch (e) {
    console.error(e);
    status.set('err', friendly(e));
  } finally { btn.disabled = false; btn.textContent = label; }
}
const field = (label, input, cls = 'f') => $('label', { class: cls }, label, input);
function sel(opts, value) {
  const s = $('select');
  for (const [v, t] of opts) s.append($('option', { value: v, selected: String(v) === String(value) || null }, t));
  return s;
}
const num = (value, min, max, step = 1) => $('input', { type: 'number', value, min, max, step });
const txt = (value = '', ph = '') => $('input', { type: 'text', value, placeholder: ph });

/** Reorderable file list (merge, images to PDF). */
function fileList(files, onChange, thumbs) {
  const ul = $('ul', { class: 'files' });
  const draw = () => {
    ul.replaceChildren(...files.map((f, i) => $('li', {},
      thumbs ? $('img', { src: f.url, alt: '' }) : null,
      $('span', { class: 'nm', title: f.file.name }, `${i + 1}. ${f.file.name}`),
      $('span', { class: 'sz' }, fmtSize(f.file.size)),
      $('button', { class: 'ib', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0 || null, onclick: () => { [files[i - 1], files[i]] = [files[i], files[i - 1]]; draw(); } }, '↑'),
      $('button', { class: 'ib', title: 'Move down', 'aria-label': 'Move down', disabled: i === files.length - 1 || null, onclick: () => { [files[i + 1], files[i]] = [files[i], files[i + 1]]; draw(); } }, '↓'),
      $('button', { class: 'ib', title: 'Remove', 'aria-label': 'Remove', onclick: () => { files.splice(i, 1); draw(); } }, '✕'))));
    onChange();
  };
  draw();
  ul.redraw = draw;
  return ul;
}

/** Single-PDF tools share this: drop zone, then the tool's own panel once a file is chosen. */
function singlePdf(body, build) {
  const holder = $('div');
  const pick = dropzone({
    accept: 'application/pdf,.pdf',
    onFiles: async ([file]) => {
      holder.replaceChildren($('p', { class: 'hint' }, 'Opening ' + file.name + '…'));
      try {
        const buf = await readBuf(file);
        const pdf = await loadJs(buf);
        holder.replaceChildren(
          $('div', { class: 'panel' }, $('div', { class: 'row' },
            $('strong', { style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis' }, file.name),
            $('span', { class: 'hint', style: 'margin:0' }, `${pdf.numPages} page${pdf.numPages > 1 ? 's' : ''} · ${fmtSize(file.size)}`))));
        await build(holder, { file, buf, pdf, name: baseName(file.name) });
      } catch (e) {
        console.error(e);
        holder.replaceChildren($('div', { class: 'status show err' }, friendly(e)));
      }
    },
  });
  body.append(pick, holder);
}

/* ---------- tools ---------- */
const TOOLS = [
  { id: 'merge', ic: '🧩', title: 'Merge PDFs', desc: 'Join several PDFs into one, in the order you choose.', run: merge },
  { id: 'split', ic: '✂️', title: 'Split PDF', desc: 'Cut a PDF into single pages or into page ranges.', run: split },
  { id: 'organize', ic: '🗂️', title: 'Organize pages', desc: 'Reorder, rotate and delete pages by dragging thumbnails.', run: organize },
  { id: 'compress', ic: '🗜️', title: 'Compress PDF', desc: 'Make scanned and image-heavy PDFs smaller.', run: compress },
  { id: 'sign', ic: '✍️', title: 'Sign & fill', desc: 'Draw or type a signature, add text, dates and ticks.', run: sign },
  { id: 'images-to-pdf', ic: '🖼️', title: 'Images to PDF', desc: 'Turn JPG, PNG or WebP photos into one PDF.', run: imagesToPdf },
  { id: 'pdf-to-images', ic: '📸', title: 'PDF to images', desc: 'Save every page as a PNG or JPG picture.', run: pdfToImages },
  { id: 'page-numbers', ic: '🔢', title: 'Page numbers', desc: 'Add page numbers in the position and style you want.', run: pageNumbers },
  { id: 'watermark', ic: '💧', title: 'Watermark', desc: 'Stamp text like DRAFT or CONFIDENTIAL on every page.', run: watermark },
  { id: 'rotate', ic: '🔄', title: 'Rotate PDF', desc: 'Turn all pages, or only some pages, the right way up.', run: rotate },
  { id: 'remove-pages', ic: '🗑️', title: 'Remove pages', desc: 'Delete the pages you list and keep the rest.', run: removePages },
  { id: 'pdf-to-text', ic: '📝', title: 'PDF to text', desc: 'Copy out all the text of a PDF as a .txt file.', run: pdfToText },
  { id: 'metadata', ic: '🏷️', title: 'Edit properties', desc: 'Change or wipe the title, author and other hidden details.', run: metadata },
];

/* Merge */
function merge(body) {
  const files = [];
  const status = statusBox();
  const btn = $('button', { class: 'btn', onclick: () => run(btn, status, async (say) => {
    if (files.length < 2) throw new Error('Add at least two PDFs.');
    const out = await L().PDFDocument.create();
    for (const [i, f] of files.entries()) {
      say(`Adding ${i + 1} of ${files.length}: ${f.file.name}`);
      let src;
      try { src = await loadLib(await readBuf(f.file)); }
      catch (e) { throw new Error(`${f.file.name}: ${friendly(e)}`); }
      (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p));
    }
    const bytes = await out.save();
    download(bytes, 'merged.pdf');
    return `Done: ${out.getPageCount()} pages, ${fmtSize(bytes.length)}. Your download has started.`;
  }) }, 'Merge PDFs');
  const panel = $('div', { class: 'panel', style: 'display:none' });
  const list = fileList(files, () => { panel.style.display = files.length ? '' : 'none'; });
  panel.append(list, $('div', { class: 'row', style: 'margin-top:14px' }, btn), status);
  body.append(dropzone({ accept: 'application/pdf,.pdf', multiple: true, onFiles: (fs) => { files.push(...fs.map((file) => ({ file }))); list.redraw(); } }), panel);
}

/* Split */
function split(body) {
  singlePdf(body, (holder, { buf, pdf, name }) => {
    const mode = sel([['each', 'Every page as its own PDF'], ['ranges', 'Each range as its own PDF'], ['extract', 'Pull chosen pages into one PDF']], 'each');
    const ranges = txt('', `e.g. 1-3, 5, 8-${pdf.numPages}`);
    const rf = field('Pages', ranges, 'f grow'); rf.style.display = 'none';
    mode.addEventListener('change', () => { rf.style.display = mode.value === 'each' ? 'none' : ''; });
    const status = statusBox();
    const btn = $('button', { class: 'btn', onclick: () => run(btn, status, async (say) => {
      const n = pdf.numPages;
      let groups = mode.value === 'each' ? [...Array(n).keys()].map((i) => [i]) : parseRanges(ranges.value, n);
      if (mode.value === 'extract') groups = [groups.flat()];
      const src = await loadLib(buf);
      const outs = [];
      for (const [gi, g] of groups.entries()) {
        say(`Making file ${gi + 1} of ${groups.length}…`);
        const doc = await L().PDFDocument.create();
        (await doc.copyPages(src, g)).forEach((p) => doc.addPage(p));
        const label = g.length === 1 ? `page-${g[0] + 1}` : `pages-${g[0] + 1}-${g[g.length - 1] + 1}`;
        outs.push({ name: `${name}-${mode.value === 'extract' ? 'extract' : label}.pdf`, bytes: await doc.save() });
      }
      downloadMany(outs, `${name}-split.zip`);
      return `Done: ${outs.length} file${outs.length > 1 ? 's' : ''}${outs.length > 1 ? ' in one .zip' : ''}. Your download has started.`;
    }) }, 'Split PDF');
    holder.append($('div', { class: 'panel' }, $('div', { class: 'row' }, field('How to split', mode), rf), $('div', { class: 'row' }, btn), status));
  });
}

/* Organize */
function organize(body) {
  singlePdf(body, async (holder, { buf, pdf, name }) => {
    const pages = [...Array(pdf.numPages).keys()].map((i) => ({ src: i, rot: 0 }));
    const grid = $('div', { class: 'thumbs' });
    const status = statusBox();
    const canvases = [];
    let dragFrom = null;
    const draw = () => {
      grid.replaceChildren(...pages.map((p, i) => {
        const c = canvases[p.src];
        const holderIm = $('div', { class: 'im' }, c);
        c.style.transform = `rotate(${p.rot}deg)`;
        const card = $('div', { class: 'th', draggable: 'true' },
          holderIm,
          $('span', { class: 'no' }, `Page ${p.src + 1}`),
          $('div', { class: 'bar' },
            $('button', { class: 'ib', title: 'Move earlier', 'aria-label': 'Move earlier', disabled: i === 0 || null, onclick: () => { [pages[i - 1], pages[i]] = [pages[i], pages[i - 1]]; draw(); } }, '←'),
            $('button', { class: 'ib', title: 'Rotate left', 'aria-label': 'Rotate left', onclick: () => { p.rot = (p.rot + 270) % 360; draw(); } }, '⟲'),
            $('button', { class: 'ib', title: 'Rotate right', 'aria-label': 'Rotate right', onclick: () => { p.rot = (p.rot + 90) % 360; draw(); } }, '⟳'),
            $('button', { class: 'ib', title: 'Delete page', 'aria-label': 'Delete page', onclick: () => { pages.splice(i, 1); draw(); } }, '✕'),
            $('button', { class: 'ib', title: 'Move later', 'aria-label': 'Move later', disabled: i === pages.length - 1 || null, onclick: () => { [pages[i + 1], pages[i]] = [pages[i], pages[i + 1]]; draw(); } }, '→')));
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
      count.textContent = `${pages.length} page${pages.length === 1 ? '' : 's'} in the new file. Drag to reorder.`;
    };
    const count = $('p', { class: 'hint', style: 'margin:0 0 12px' });
    const btn = $('button', { class: 'btn', onclick: () => run(btn, status, async () => {
      if (!pages.length) throw new Error('You deleted every page. Keep at least one.');
      const src = await loadLib(buf);
      const doc = await L().PDFDocument.create();
      const copied = await doc.copyPages(src, pages.map((p) => p.src));
      copied.forEach((pg, i) => {
        if (pages[i].rot) pg.setRotation(L().degrees((pg.getRotation().angle + pages[i].rot) % 360));
        doc.addPage(pg);
      });
      download(await doc.save(), `${name}-organized.pdf`);
    }) }, 'Save new PDF');
    const reset = $('button', { class: 'btn ghost', onclick: () => { pages.splice(0, pages.length, ...[...Array(pdf.numPages).keys()].map((i) => ({ src: i, rot: 0 }))); draw(); } }, 'Start over');
    const panel = $('div', { class: 'panel' }, count, grid, $('div', { class: 'row', style: 'margin-top:16px' }, btn, reset), status);
    holder.append(panel);
    count.textContent = 'Drawing page previews…';
    for (let i = 1; i <= pdf.numPages; i++) {
      canvases.push((await renderPage(pdf, i, { width: 220 })).canvas);
      if (i % 12 === 0 || i === pdf.numPages) { count.textContent = `Drawing previews ${i} of ${pdf.numPages}…`; }
    }
    draw();
  });
}

/* Compress */
function compress(body) {
  singlePdf(body, (holder, { file, buf, pdf, name }) => {
    const level = sel([['strong', 'Smallest file (lower quality)'], ['balanced', 'Balanced (recommended)'], ['light', 'Best quality (less saving)']], 'balanced');
    const gray = $('input', { type: 'checkbox' });
    const status = statusBox();
    const btn = $('button', { class: 'btn', onclick: () => run(btn, status, async (say) => {
      const cfg = { strong: [96, 0.5], balanced: [130, 0.68], light: [170, 0.82] }[level.value];
      const doc = await L().PDFDocument.create();
      for (let i = 1; i <= pdf.numPages; i++) {
        say(`Compressing page ${i} of ${pdf.numPages}…`);
        const { canvas, page } = await renderPage(pdf, i, { scale: cfg[0] / 72 });
        if (gray.checked) {
          const ctx = canvas.getContext('2d');
          const d = ctx.getImageData(0, 0, canvas.width, canvas.height); const a = d.data;
          for (let j = 0; j < a.length; j += 4) { const y = a[j] * 0.299 + a[j + 1] * 0.587 + a[j + 2] * 0.114; a[j] = a[j + 1] = a[j + 2] = y; }
          ctx.putImageData(d, 0, 0);
        }
        const jpg = await doc.embedJpg(await blobBytes(await canvasBlob(canvas, 'image/jpeg', cfg[1])));
        const vp = page.getViewport({ scale: 1 });
        const p = doc.addPage([vp.width, vp.height]);
        p.drawImage(jpg, { x: 0, y: 0, width: vp.width, height: vp.height });
        canvas.width = canvas.height = 0;
      }
      const bytes = await doc.save();
      const saved = 1 - bytes.length / file.size;
      if (saved <= 0.02) {
        return `This PDF is already small (${fmtSize(file.size)}); compressing would make it ${fmtSize(bytes.length)}. Nothing was downloaded. Try "Smallest file", or keep the original.`;
      }
      download(bytes, `${name}-compressed.pdf`);
      return `Done: ${fmtSize(file.size)} → ${fmtSize(bytes.length)} (${Math.round(saved * 100)}% smaller). Your download has started.`;
    }) }, 'Compress PDF');
    holder.append($('div', { class: 'panel' },
      $('div', { class: 'row' }, field('Strength', level), $('label', { class: 'c' }, gray, 'Black and white (smaller)')),
      $('p', { class: 'hint' }, 'Best for scans and photos. Pages are turned into pictures, so text in the new file can no longer be selected or searched.'),
      $('div', { class: 'row', style: 'margin-top:12px' }, btn), status));
  });
}

/* Images to PDF */
function imagesToPdf(body) {
  const files = [];
  const status = statusBox();
  const size = sel([['fit', 'Same as each image'], ['a4', 'A4'], ['letter', 'US Letter']], 'a4');
  const orient = sel([['auto', 'Automatic'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], 'auto');
  const margin = sel([['0', 'None'], ['20', 'Small'], ['40', 'Large']], '20');
  const btn = $('button', { class: 'btn', onclick: () => run(btn, status, async (say) => {
    if (!files.length) throw new Error('Add at least one image.');
    const doc = await L().PDFDocument.create();
    for (const [i, f] of files.entries()) {
      say(`Adding image ${i + 1} of ${files.length}…`);
      const bmp = await createImageBitmap(f.file); // applies the photo's EXIF rotation
      const c = $('canvas'); c.width = bmp.width; c.height = bmp.height;
      const ctx = c.getContext('2d');
      const isPng = f.file.type === 'image/png';
      if (!isPng) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(bmp, 0, 0); bmp.close();
      const img = isPng ? await doc.embedPng(await blobBytes(await canvasBlob(c, 'image/png'))) : await doc.embedJpg(await blobBytes(await canvasBlob(c, 'image/jpeg', 0.92)));
      const m = +margin.value;
      let pw, ph;
      if (size.value === 'fit') { pw = img.width * 0.75 + 2 * m; ph = img.height * 0.75 + 2 * m; }
      else {
        [pw, ph] = size.value === 'a4' ? [595.28, 841.89] : [612, 792];
        const land = orient.value === 'landscape' || (orient.value === 'auto' && img.width > img.height);
        if (land) [pw, ph] = [ph, pw];
      }
      const k = Math.min((pw - 2 * m) / img.width, (ph - 2 * m) / img.height);
      const w = img.width * k, h = img.height * k;
      doc.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
    }
    const bytes = await doc.save();
    download(bytes, 'images.pdf');
    return `Done: ${files.length} page${files.length > 1 ? 's' : ''}, ${fmtSize(bytes.length)}. Your download has started.`;
  }) }, 'Make PDF');
  const panel = $('div', { class: 'panel', style: 'display:none' });
  const list = fileList(files, () => { panel.style.display = files.length ? '' : 'none'; }, true);
  panel.append(list, $('div', { class: 'row', style: 'margin-top:14px' }, field('Page size', size), field('Orientation', orient), field('Margin', margin)), $('div', { class: 'row' }, btn), status);
  body.append(dropzone({ accept: 'image/jpeg,image/png,image/webp,image/gif,image/bmp', multiple: true, onFiles: (fs) => { files.push(...fs.map((file) => ({ file, url: URL.createObjectURL(file) }))); list.redraw(); } }), panel);
}

/* PDF to images */
function pdfToImages(body) {
  singlePdf(body, (holder, { pdf, name }) => {
    const fmt = sel([['png', 'PNG (sharp, bigger)'], ['jpg', 'JPG (smaller)']], 'png');
    const dpi = sel([['72', 'Screen (72 DPI)'], ['150', 'Standard (150 DPI)'], ['300', 'Print (300 DPI)']], '150');
    const ranges = txt('', `All pages, or e.g. 1-3, 7`);
    const status = statusBox();
    const btn = $('button', { class: 'btn', onclick: () => run(btn, status, async (say) => {
      const list = ranges.value.trim() ? parseRanges(ranges.value, pdf.numPages).flat() : [...Array(pdf.numPages).keys()];
      const outs = [];
      for (const [k, i] of list.entries()) {
        say(`Saving page ${i + 1} (${k + 1} of ${list.length})…`);
        const { canvas } = await renderPage(pdf, i + 1, { scale: +dpi.value / 72 });
        const b = await canvasBlob(canvas, fmt.value === 'png' ? 'image/png' : 'image/jpeg', 0.9);
        outs.push({ name: `${name}-page-${i + 1}.${fmt.value}`, bytes: await blobBytes(b) });
        canvas.width = canvas.height = 0;
      }
      downloadMany(outs, `${name}-images.zip`);
      return `Done: ${outs.length} image${outs.length > 1 ? 's' : ''}${outs.length > 1 ? ' in one .zip' : ''}. Your download has started.`;
    }) }, 'Save images');
    holder.append($('div', { class: 'panel' }, $('div', { class: 'row' }, field('Format', fmt), field('Quality', dpi), field('Pages', ranges, 'f grow')), $('div', { class: 'row' }, btn), status));
  });
}

/* Page numbers */
function pageNumbers(body) {
  singlePdf(body, (holder, { buf, pdf, name }) => {
    const pos = sel([['bc', 'Bottom centre'], ['br', 'Bottom right'], ['bl', 'Bottom left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['tl', 'Top left']], 'bc');
    const style = sel([['{n}', '1'], ['Page {n}', 'Page 1'], ['Page {n} of {total}', 'Page 1 of 9'], ['{n} / {total}', '1 / 9'], ['- {n} -', '- 1 -']], '{n}');
    const start = num(1, 0, 99999);
    const size = num(11, 6, 48);
    const color = $('input', { type: 'color', value: '#222222' });
    const skip = $('input', { type: 'checkbox' });
    const status = statusBox();
    const btn = $('button', { class: 'btn', onclick: () => run(btn, status, async () => {
      const doc = await loadLib(buf);
      const font = await doc.embedFont(L().StandardFonts.Helvetica);
      const pages = doc.getPages();
      const first = skip.checked ? 1 : 0;
      const total = pages.length - first + (+start.value) - 1;
      const sz = +size.value, col = hexRgb(color.value), m = 28;
      pages.forEach((p, i) => {
        if (i < first) return;
        const label = style.value.replace('{n}', i - first + (+start.value)).replace('{total}', total);
        const { width, height } = p.getSize();
        const { x: ox, y: oy } = p.getCropBox ? p.getCropBox() : { x: 0, y: 0 };
        const w = font.widthOfTextAtSize(label, sz);
        const x = ox + (pos.value[1] === 'c' ? (width - w) / 2 : pos.value[1] === 'r' ? width - m - w : m);
        const y = oy + (pos.value[0] === 'b' ? m - sz / 2 : height - m - sz / 2);
        p.drawText(label, { x, y, size: sz, font, color: col });
      });
      download(await doc.save(), `${name}-numbered.pdf`);
    }) }, 'Add page numbers');
    holder.append($('div', { class: 'panel' },
      $('div', { class: 'row' }, field('Position', pos), field('Style', style), field('First number', start), field('Size', size), field('Colour', color)),
      $('div', { class: 'row' }, $('label', { class: 'c' }, skip, `Don't number the first page (cover)`)),
      $('div', { class: 'row' }, btn), status));
  });
}

/* Watermark */
function watermark(body) {
  singlePdf(body, (holder, { buf, name }) => {
    const text = txt('CONFIDENTIAL');
    const size = num(60, 8, 200);
    const opacity = sel([['0.12', 'Very light'], ['0.22', 'Light'], ['0.4', 'Medium'], ['0.7', 'Strong']], '0.22');
    const angle = sel([['45', 'Diagonal'], ['0', 'Straight']], '45');
    const color = $('input', { type: 'color', value: '#c81e1e' });
    const status = statusBox();
    const btn = $('button', { class: 'btn', onclick: () => run(btn, status, async () => {
      const t = text.value.trim();
      if (!t) throw new Error('Type the watermark text.');
      const doc = await loadLib(buf);
      const font = await doc.embedFont(L().StandardFonts.HelveticaBold);
      const sz = +size.value, op = +opacity.value, a = +angle.value * Math.PI / 180;
      let img = null, iw, ih;
      if (!canEncode(font, t)) { const r = await textPng(t, sz, color.value, 'Helvetica, Arial, sans-serif', 'bold'); img = await doc.embedPng(r.bytes); iw = r.w; ih = r.h; }
      else { iw = font.widthOfTextAtSize(t, sz); ih = sz * 0.72; }
      for (const p of doc.getPages()) {
        const { width, height } = p.getSize();
        const box = p.getCropBox();
        const cx = box.x + width / 2, cy = box.y + height / 2;
        // start point so that the text's centre sits on the page centre after rotation
        const x = cx - (iw / 2) * Math.cos(a) + (ih / 2) * Math.sin(a);
        const y = cy - (iw / 2) * Math.sin(a) - (ih / 2) * Math.cos(a);
        const rot = L().degrees(+angle.value);
        if (img) p.drawImage(img, { x, y, width: iw, height: ih, rotate: rot, opacity: op });
        else p.drawText(t, { x, y, size: sz, font, color: hexRgb(color.value), rotate: rot, opacity: op });
      }
      download(await doc.save(), `${name}-watermarked.pdf`);
    }) }, 'Add watermark');
    holder.append($('div', { class: 'panel' },
      $('div', { class: 'row' }, field('Text', text, 'f grow'), field('Size', size)),
      $('div', { class: 'row' }, field('Strength', opacity), field('Angle', angle), field('Colour', color)),
      $('div', { class: 'row' }, btn), status));
  });
}

/* Rotate */
function rotate(body) {
  singlePdf(body, (holder, { buf, pdf, name }) => {
    const by = sel([['90', '90° clockwise'], ['180', '180° (upside down)'], ['270', '90° anticlockwise']], '90');
    const ranges = txt('', 'All pages, or e.g. 2, 5-7');
    const status = statusBox();
    const btn = $('button', { class: 'btn', onclick: () => run(btn, status, async () => {
      const doc = await loadLib(buf);
      const list = ranges.value.trim() ? new Set(parseRanges(ranges.value, pdf.numPages).flat()) : null;
      doc.getPages().forEach((p, i) => { if (!list || list.has(i)) p.setRotation(L().degrees((p.getRotation().angle + +by.value) % 360)); });
      download(await doc.save(), `${name}-rotated.pdf`);
    }) }, 'Rotate PDF');
    holder.append($('div', { class: 'panel' }, $('div', { class: 'row' }, field('Turn', by), field('Pages', ranges, 'f grow')), $('div', { class: 'row' }, btn), status));
  });
}

/* Remove pages */
function removePages(body) {
  singlePdf(body, (holder, { buf, pdf, name }) => {
    const ranges = txt('', 'e.g. 2, 4-6');
    const status = statusBox();
    const btn = $('button', { class: 'btn', onclick: () => run(btn, status, async () => {
      const drop = new Set(parseRanges(ranges.value, pdf.numPages).flat());
      if (drop.size >= pdf.numPages) throw new Error('That would remove every page. Keep at least one.');
      const src = await loadLib(buf);
      const keep = src.getPageIndices().filter((i) => !drop.has(i));
      const doc = await L().PDFDocument.create();
      (await doc.copyPages(src, keep)).forEach((p) => doc.addPage(p));
      download(await doc.save(), `${name}-trimmed.pdf`);
      return `Done: removed ${drop.size} page${drop.size > 1 ? 's' : ''}, ${keep.length} left. Your download has started.`;
    }) }, 'Remove pages');
    holder.append($('div', { class: 'panel' }, $('div', { class: 'row' }, field('Pages to remove', ranges, 'f grow')), $('div', { class: 'row' }, btn), status));
  });
}

/* PDF to text */
function pdfToText(body) {
  singlePdf(body, async (holder, { pdf, name }) => {
    const area = $('textarea', { readonly: true, 'aria-label': 'Text from the PDF' });
    const status = statusBox();
    const dl = $('button', { class: 'btn', onclick: () => download(new Blob([area.value], { type: 'text/plain;charset=utf-8' }), `${name}.txt`) }, 'Download .txt');
    const copy = $('button', { class: 'btn ghost', onclick: async () => { await navigator.clipboard.writeText(area.value); status.set('ok', 'Copied to the clipboard.'); } }, 'Copy all');
    holder.append($('div', { class: 'panel' }, area, $('div', { class: 'row', style: 'margin-top:12px' }, dl, copy), status));
    let out = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      status.set('info', `Reading page ${i} of ${pdf.numPages}…`);
      const tc = await (await pdf.getPage(i)).getTextContent();
      let s = '';
      for (const it of tc.items) { s += it.str || ''; if (it.hasEOL) s += '\n'; }
      out += (pdf.numPages > 1 ? `--- Page ${i} ---\n` : '') + s.trim() + '\n\n';
    }
    area.value = out.trim();
    if (!out.replace(/--- Page \d+ ---/g, '').trim()) status.set('err', 'No text found. This PDF is probably a scan (pictures of pages), which has no text inside to copy.');
    else status.set('ok', `Read ${pdf.numPages} page${pdf.numPages > 1 ? 's' : ''}.`);
  });
}

/* Metadata */
function metadata(body) {
  singlePdf(body, async (holder, { buf, name }) => {
    const doc = await loadLib(buf);
    const f = {
      title: txt(doc.getTitle() || ''), author: txt(doc.getAuthor() || ''), subject: txt(doc.getSubject() || ''),
      keywords: txt(doc.getKeywords() || '', 'comma, separated'), creator: txt(doc.getCreator() || ''), producer: txt(doc.getProducer() || ''),
    };
    const status = statusBox();
    const save = $('button', { class: 'btn', onclick: () => run(save, status, async () => {
      const d = await loadLib(buf);
      d.setTitle(f.title.value); d.setAuthor(f.author.value); d.setSubject(f.subject.value);
      d.setKeywords(f.keywords.value.split(',').map((s) => s.trim()).filter(Boolean));
      d.setCreator(f.creator.value); d.setProducer(f.producer.value); d.setModificationDate(new Date());
      download(await d.save({ updateFieldAppearances: false }), `${name}.pdf`);
    }) }, 'Save PDF');
    const wipe = $('button', { class: 'btn ghost', onclick: () => run(wipe, status, async () => {
      const d = await loadLib(buf);
      d.setTitle(''); d.setAuthor(''); d.setSubject(''); d.setKeywords([]); d.setCreator(''); d.setProducer('');
      d.setCreationDate(new Date(0)); d.setModificationDate(new Date(0));
      download(await d.save(), `${name}-clean.pdf`);
      return 'Done: title, author, subject, keywords, app names and dates were wiped. Your download has started.';
    }) }, 'Wipe all properties');
    holder.append($('div', { class: 'panel' },
      $('div', { class: 'row' }, field('Title', f.title, 'f grow'), field('Author', f.author, 'f grow')),
      $('div', { class: 'row' }, field('Subject', f.subject, 'f grow'), field('Keywords', f.keywords, 'f grow')),
      $('div', { class: 'row' }, field('Made with (creator)', f.creator, 'f grow'), field('Producer', f.producer, 'f grow')),
      $('div', { class: 'row' }, save, wipe), status));
  });
}

/* Sign & fill */
function sign(body) {
  singlePdf(body, async (holder, { buf, pdf, name }) => {
    const items = [];
    let mode = null, sigPng = null, active = null;
    const size = sel([[9, '9'], [11, '11'], [12, '12'], [14, '14'], [18, '18'], [24, '24']], 12);
    const color = $('input', { type: 'color', value: '#111111', 'aria-label': 'Text colour' });
    const hint = $('span', { class: 'hint', style: 'margin:0' }, 'Pick what to add, then click on the page.');
    const status = statusBox();
    const modeBtns = {};
    const setMode = (m) => {
      mode = mode === m ? null : m;
      for (const [k, b] of Object.entries(modeBtns)) b.classList.toggle('on', k === mode);
      pagesEl.querySelectorAll('.pg').forEach((p) => p.classList.toggle('placing', !!mode));
      hint.textContent = mode ? 'Now click on the page where it should go.' : 'Pick what to add, then click on the page.';
    };
    const mk = (k, label, fn) => (modeBtns[k] = $('button', { class: 'btn ghost sm', onclick: fn || (() => setMode(k)) }, label));
    const bar = $('div', { class: 'sticky' },
      mk('sig', '✍️ Signature', async () => { if (!sigPng) { sigPng = await signatureModal(); if (!sigPng) return; } setMode('sig'); }),
      mk('text', 'T Text'), mk('date', '📅 Date'), mk('tick', '✓ Tick'), mk('cross', '✕ Cross'),
      $('label', { class: 'c' }, 'Size', size), color,
      $('button', { class: 'btn ghost sm', onclick: async () => { const s = await signatureModal(); if (s) { sigPng = s; if (mode !== 'sig') setMode('sig'); } } }, 'New signature'),
      $('span', { style: 'flex:1' }));
    const saveBtn = $('button', { class: 'btn sm', onclick: () => run(saveBtn, status, () => saveSigned()) }, 'Save signed PDF');
    bar.append(saveBtn);
    const pagesEl = $('div', { class: 'pages' });
    holder.append(bar, $('div', { style: 'margin:8px 0' }, hint), status, pagesEl);

    const views = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const s = Math.min(1.6, Math.max(0.5, (Math.min(860, holder.clientWidth || 860)) / base.width));
      const { canvas, vp } = await renderPage(pdf, i, { scale: s * (window.devicePixelRatio > 1 ? 2 : 1) });
      const pg = $('div', { class: 'pg', style: `width:${base.width * s}px;aspect-ratio:${base.width}/${base.height}` }, canvas);
      const view = { pg, s, page: i - 1, vp1: base };
      views.push(view);
      pg.addEventListener('click', (e) => {
        if (!mode || e.target.closest('.it')) return;
        const r = pg.getBoundingClientRect();
        const k = r.width / (base.width * s); // page may be shrunk by CSS on small screens
        place(view, (e.clientX - r.left) / k, (e.clientY - r.top) / k);
      });
      pagesEl.append(pg);
      void vp;
    }

    function place(view, x, y) {
      const fs = +size.value * view.s;
      const it = { view, type: mode, x, y, color: color.value, size: +size.value };
      const el = $('div', { class: 'it' });
      it.el = el;
      if (mode === 'sig') {
        it.png = sigPng; const w = 180 * view.s * 0.75, h = w * sigPng.h / sigPng.w;
        it.w = w; it.h = h; it.x = x - w / 2; it.y = y - h / 2;
        el.append($('img', { src: sigPng.url, alt: 'signature' }), $('span', { class: 'rs', title: 'Resize' }, '⤡'));
      } else {
        const t = mode === 'date' ? new Date().toLocaleDateString() : mode === 'tick' ? '✓' : mode === 'cross' ? '✕' : 'Type here';
        const span = $('span', { class: 'tx', contenteditable: mode === 'text' || mode === 'date' ? 'plaintext-only' : 'false', spellcheck: 'false', style: `font-size:${fs}px;color:${it.color}` }, t);
        el.append(span); it.span = span;
        it.y = y - fs * 0.6; it.x = x - 2;
      }
      el.append($('button', { class: 'x', title: 'Remove', 'aria-label': 'Remove', onclick: (e) => { e.stopPropagation(); el.remove(); items.splice(items.indexOf(it), 1); } }, '✕'),
        $('span', { class: 'mv', title: 'Drag to move' }, '✥'));
      position(it);
      drag(it);
      view.pg.append(el);
      items.push(it);
      if (it.type === 'text') { it.span.focus(); document.getSelection().selectAllChildren(it.span); }
      if (mode !== 'sig') setMode(mode); // one text box per click; keeps signature mode for repeated signing
    }
    function position(it) {
      const k = it.view.pg.getBoundingClientRect().width / (it.view.vp1.width * it.view.s) || 1;
      Object.assign(it.el.style, { left: it.x * k + 'px', top: it.y * k + 'px' });
      if (it.w) Object.assign(it.el.style, { width: it.w * k + 'px', height: it.h * k + 'px' });
    }
    function drag(it) {
      const start = (e, kind) => {
        e.preventDefault(); e.stopPropagation();
        const k = it.view.pg.getBoundingClientRect().width / (it.view.vp1.width * it.view.s) || 1;
        const sx = e.clientX, sy = e.clientY, ox = it.x, oy = it.y, ow = it.w, oh = it.h;
        if (active) active.el.classList.remove('act'); active = it; it.el.classList.add('act');
        const mv = (ev) => {
          const dx = (ev.clientX - sx) / k, dy = (ev.clientY - sy) / k;
          if (kind === 'move') { it.x = ox + dx; it.y = oy + dy; }
          else { it.w = Math.max(20, ow + dx); it.h = it.w * oh / ow; }
          position(it);
        };
        const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
        addEventListener('pointermove', mv); addEventListener('pointerup', up);
      };
      it.el.querySelector('.mv').addEventListener('pointerdown', (e) => start(e, 'move'));
      const rs = it.el.querySelector('.rs');
      if (rs) rs.addEventListener('pointerdown', (e) => start(e, 'resize'));
      if (it.type === 'sig' || it.type === 'tick' || it.type === 'cross') it.el.addEventListener('pointerdown', (e) => { if (!e.target.closest('button,.rs,.mv')) start(e, 'move'); });
    }
    addEventListener('resize', () => items.forEach(position));

    async function saveSigned() {
      if (!items.length) throw new Error('Add a signature or some text first.');
      const doc = await loadLib(buf);
      const font = await doc.embedFont(L().StandardFonts.Helvetica);
      const sym = await doc.embedFont(L().StandardFonts.ZapfDingbats);
      const sigCache = new Map();
      for (const it of items) {
        const page = doc.getPage(it.view.page);
        const box = page.getCropBox();
        const s = it.view.s, H = it.view.vp1.height;
        const toPdf = (px, py) => [box.x + px / s, box.y + H - py / s];
        if (it.type === 'sig') {
          let img = sigCache.get(it.png);
          if (!img) { img = await doc.embedPng(it.png.bytes); sigCache.set(it.png, img); }
          const [x, y] = toPdf(it.x, it.y + it.h);
          page.drawImage(img, { x, y, width: it.w / s, height: it.h / s });
          continue;
        }
        const sz = it.size, col = hexRgb(it.color);
        const text = it.span.innerText.replace(/\n$/, '');
        if (!text.trim()) continue;
        const [x, top] = toPdf(it.x + 1, it.y + 1);
        if (it.type === 'tick' || it.type === 'cross') {
          page.drawText(it.type === 'tick' ? '✔' : '✘', { x, y: top - sz * 0.85, size: sz, font: sym, color: col });
          continue;
        }
        if (canEncode(font, text)) {
          text.split('\n').forEach((line, i) => page.drawText(line, { x, y: top - sz * 0.1 - font.heightAtSize(sz, { descender: false }) - i * sz * 1.2, size: sz, font, color: col }));
        } else {
          const r = await textPng(text, sz, it.color);
          page.drawImage(await doc.embedPng(r.bytes), { x, y: top - r.h, width: r.w, height: r.h });
        }
      }
      download(await doc.save(), `${name}-signed.pdf`);
    }
  });
}

function signatureModal() {
  return new Promise((resolve) => {
    let tab = 'draw';
    const pad = $('canvas', { class: 'pad' });
    const typed = txt('', 'Type your name');
    const style = sel([['"Segoe Script","Brush Script MT","Snell Roundhand",cursive', 'Script'], ['Georgia,serif', 'Classic'], ['Helvetica,Arial,sans-serif', 'Plain']], '');
    const typeBox = $('div', { style: 'display:none' }, $('div', { class: 'row' }, field('Your name', typed, 'f grow'), field('Style', style)));
    const tabs = $('div', { class: 'tabs' });
    const tb = (k, l) => $('button', { class: 'btn sm ' + (k === tab ? 'on' : 'ghost'), onclick: () => { tab = k; pad.style.display = k === 'draw' ? '' : 'none'; typeBox.style.display = k === 'type' ? '' : 'none'; [...tabs.children].forEach((b, i) => b.className = 'btn sm ' + ((i === 0) === (k === 'draw') ? 'on' : 'ghost')); } }, l);
    tabs.append(tb('draw', 'Draw'), tb('type', 'Type'));
    let drawn = false;
    const close = (v) => { m.remove(); resolve(v); };
    const m = $('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Create signature' },
      $('div', { class: 'box' }, $('h3', {}, 'Your signature'), tabs, pad, typeBox,
        $('p', { class: 'hint' }, 'It stays on this device and is only added to the PDF you save.'),
        $('div', { class: 'row', style: 'margin-top:12px' },
          $('button', { class: 'btn', onclick: async () => {
            if (tab === 'draw') { if (!drawn) return alert('Draw your signature first.'); close(await trimToPng(pad)); }
            else { if (!typed.value.trim()) return alert('Type your name first.'); const r = await textPng(typed.value.trim(), 40, '#10204a', style.value); close({ ...r, url: URL.createObjectURL(new Blob([r.bytes], { type: 'image/png' })) }); }
          } }, 'Use this signature'),
          $('button', { class: 'btn ghost', onclick: () => { const c = pad.getContext('2d'); c.clearRect(0, 0, pad.width, pad.height); drawn = false; } }, 'Clear'),
          $('button', { class: 'btn ghost', onclick: () => close(null) }, 'Cancel'))));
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

/* ---------- pages ---------- */
function home(main) {
  main.append(
    $('section', { class: 'hero' },
      $('h1', {}, 'Every PDF tool you pay for. Free.'),
      $('p', {}, 'Merge, split, compress, sign and convert PDFs. Everything runs inside your browser, so your files are never uploaded. No account, no limits, no watermark.')),
    $('div', { class: 'wrap' },
      $('nav', { class: 'grid', 'aria-label': 'PDF tools' }, TOOLS.map((t) => $('a', { class: 'card', href: '#' + t.id },
        $('span', { class: 'ic', 'aria-hidden': 'true' }, t.ic), $('span', {}, $('h2', {}, t.title), $('p', {}, t.desc))))),
      $('section', { class: 'compare' },
        $('h2', {}, 'What paid PDF sites charge for, and what you get here'),
        $('table', {},
          $('thead', {}, $('tr', {}, $('th', {}, 'Feature'), $('th', {}, 'PDF Bench'), $('th', {}, 'Typical free plan'))),
          $('tbody', {}, [
            ['Files per day', 'Unlimited', 'Often limited per day'],
            ['File size', 'Limited only by your device', 'Often capped on free plans'],
            ['Your files', 'Never leave your device', 'Usually uploaded to a server'],
            ['Batch merge / convert', 'Yes', 'Often a paid feature'],
            ['Sign PDFs', 'Yes, unlimited', 'Often limited'],
            ['Account needed', 'No', 'Often yes'],
            ['Works offline', 'Yes, after first visit', 'Usually not'],
          ].map((r) => $('tr', {}, r.map((c) => $('td', {}, c)))))))),
  );
  document.title = 'PDF Bench – free PDF tools, no upload, no limits';
}

function route() {
  const main = document.getElementById('main');
  main.replaceChildren();
  const id = location.hash.slice(1);
  const t = TOOLS.find((x) => x.id === id);
  if (!t) { home(main); return; }
  const body = $('div');
  main.append($('section', { class: 'tool' }, $('div', { class: 'wrap' },
    $('a', { class: 'back', href: '#' }, '← All tools'),
    $('h1', {}, t.title), $('p', { class: 'lead' }, t.desc + ' Free, no upload.'), body)));
  document.title = `${t.title} – free, no upload | PDF Bench`;
  t.run(body);
  main.focus({ preventScroll: true });
  scrollTo(0, 0);
}
addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// exposed for automated tests only
window.__pdfbench = { parseRanges, TOOLS };
