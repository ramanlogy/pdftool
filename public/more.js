// Every non-PDF tool. app.js passes in its shared helpers as `kit`.
import { zipSync, unzipSync } from './vendor/fflate.mjs';

export function moreTools(kit) {
  const { $, icon, dropzone, statusBox, run, field, sel, num, txt, check, actionBtn, group, workspace, download, downloadMany, fmtSize, baseName, canvasBlob, blobBytes, fileList, textPng, canEncode, L, SIZES, onLeave, cheer } = kit;

  /* ================= shared pieces ================= */
  const panel = (body) => { const h = $('div'); body.append(h); return workspace(h); };
  const area = (ph, label, value = '') => { const a = $('textarea', { class: 'write', placeholder: ph, 'aria-label': label || ph, spellcheck: 'false' }); a.value = value; return a; };
  const outArea = (label) => { const a = area('', label); a.readOnly = true; return a; };
  const hint = (t) => $('p', { class: 'hint' }, t);
  const copyBtn = (get, label = 'Copy') => {
    const b = $('button', { class: 'btn ghost wide', type: 'button', onclick: async () => {
      let msg = 'Copied';
      try { await navigator.clipboard.writeText(get()); cheer('copy'); } catch { msg = 'Copy was blocked'; }
      t.textContent = msg; setTimeout(() => { t.textContent = label; }, 1400);
    } }, icon('copy', 18));
    const t = $('span', {}, label); b.append(t); return b;
  };
  const saveText = (get, name, type = 'text/plain') => $('button', { class: 'btn ghost wide', type: 'button', onclick: () => download(new Blob([get()], { type: type + ';charset=utf-8' }), name) }, icon('download-simple', 18), 'Download');
  const on = (els, fn) => { els.forEach((e) => { e.addEventListener('input', fn); e.addEventListener('change', fn); }); fn(); };
  const nf = (n, d = 2) => Number.isFinite(n) ? (+n.toFixed(d) || 0).toLocaleString('en-US', { maximumFractionDigits: d }) : '-';
  /** Big result rows used by calculators. */
  const results = () => { const el = $('div', { class: 'results', 'aria-live': 'polite' }); el.set = (rows) => el.replaceChildren(...rows.map(([k, v], i) => $('div', { class: i ? 'res' : 'res main' }, $('span', {}, k), $('strong', {}, String(v))))); el.msg = (m) => el.replaceChildren(hint(m)); return el; };
  const n = (i) => i.value.trim() === '' ? NaN : +i.value;
  const need = (...v) => v.every(Number.isFinite);
  const calc = (body, inputs, fn, note) => { const w = panel(body); const r = results(); w.main.append(r); w.side.append(group(...inputs, note ? hint(note) : null)); on([...w.side.querySelectorAll('input,select')], () => fn(r)); return w; };
  const loadScript = (src) => new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = $('script', { src, onload: () => res(), onerror: () => { s.remove(); rej(new Error('Could not load this tool. Check your connection and try again.')); } }); document.head.append(s); });
  const debounce = (fn, ms = 200) => { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; };

  /* ================= images ================= */
  const IMG = 'image/*';
  async function loadCanvas(file) {
    let src;
    try { src = await createImageBitmap(file); }
    catch {
      const url = URL.createObjectURL(file);
      try { src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }); }
      catch { throw new Error(`"${file.name}" could not be opened. This browser cannot read that picture type${/hei[cf]$/i.test(file.name) ? ' (iPhone HEIC works in Safari only)' : ''}.`); }
      finally { URL.revokeObjectURL(url); }
    }
    const c = $('canvas'); c.width = src.width || 1000; c.height = src.height || 1000;
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); src.close?.();
    return c;
  }
  const scaled = (c, w, h) => { const o = $('canvas'); o.width = Math.max(1, Math.round(w)); o.height = Math.max(1, Math.round(h)); const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, o.width, o.height); return o; };
  const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  async function encode(c, ext, q = 0.92) {
    if (ext === 'jpg') { const o = $('canvas'); o.width = c.width; o.height = c.height; const x = o.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, o.width, o.height); x.drawImage(c, 0, 0); c = o; }
    const b = await canvasBlob(c, MIME[ext], q);
    if (!b) throw new Error('This picture is too large for the browser. Make it smaller first.');
    if (b.type !== MIME[ext]) throw new Error(`This browser cannot save ${ext.toUpperCase()} pictures. Pick another format.`);
    return blobBytes(b);
  }
  /** Keep transparency where the source may have it. */
  const sameExt = (f) => f.type === 'image/jpeg' ? 'jpg' : f.type === 'image/webp' ? 'webp' : 'png';

  /** Tools that do the same thing to one or many pictures. */
  function imageBatch(body, { options = [], action, ic, suffix, process, done }) {
    const files = []; const status = statusBox();
    const ws = $('div', { style: 'display:none' });
    const add = (fs) => { files.push(...fs.map((file) => ({ file, url: URL.createObjectURL(file) }))); list.redraw(); };
    const zone = dropzone({ accept: IMG, multiple: true, label: 'Select pictures', onFiles: add });
    const more = dropzone({ accept: IMG, multiple: true, label: 'Add more pictures', onFiles: add }); more.classList.add('slim');
    const list = fileList(files, () => { ws.style.display = files.length ? '' : 'none'; zone.style.display = files.length ? 'none' : ''; }, true);
    const w = panel(ws);
    const btn = actionBtn(action, ic, () => run(btn, status, async (say) => {
      const outs = []; let before = 0, after = 0;
      for (const [i, f] of files.entries()) {
        say(`Picture ${i + 1} of ${files.length}…`);
        const { bytes, ext } = await process(await loadCanvas(f.file), f.file, i);
        before += f.file.size; after += bytes.length;
        outs.push({ name: `${baseName(f.file.name)}${suffix}.${ext}`, bytes });
      }
      downloadMany(outs, 'pictures.zip');
      return done ? done(before, after, outs.length) : `Done: ${outs.length} picture${outs.length > 1 ? 's in one .zip' : ''}.`;
    }));
    w.main.append($('div', { class: 'card' }, list), more);
    w.side.append(group(...options), btn, status);
    body.append(zone, ws);
  }

  function compressImage(body) {
    const q = sel([['0.5', 'Smallest file'], ['0.72', 'Balanced (recommended)'], ['0.86', 'Best quality']], '0.72');
    const fmt = sel([['webp', 'WebP (smallest)'], ['jpg', 'JPG (opens everywhere)']], 'jpg');
    const max = sel([['0', 'Keep size'], ['3840', '3840 px'], ['1920', '1920 px'], ['1280', '1280 px'], ['800', '800 px']], '0');
    let kept = 0;
    imageBatch(body, { options: [field('Strength', q), field('Save as', fmt), field('Longest side', max), hint('JPG has no transparency: clear areas turn white.')], action: 'Compress', ic: 'arrows-in', suffix: '-small',
      process: async (c, f, i) => {
        if (!i) kept = 0;
        const k = +max.value ? Math.min(1, +max.value / Math.max(c.width, c.height)) : 1;
        const bytes = await encode(k < 1 ? scaled(c, c.width * k, c.height * k) : c, fmt.value, +q.value);
        if (bytes.length >= f.size && k === 1) { kept++; return { bytes: await blobBytes(f), ext: (f.name.match(/\.([^.]+)$/) || [, sameExt(f)])[1] }; }
        return { bytes, ext: fmt.value };
      },
      done: (a, b) => { const m = kept ? ` ${kept} already small, kept as is.` : ''; kept = 0; return `Done: ${fmtSize(a)} to ${fmtSize(b)}${b < a ? `, ${Math.round((1 - b / a) * 100)}% smaller` : ''}.${m}`; } });
  }

  function resizeImage(body) {
    const mode = sel([['pct', 'Percent'], ['fit', 'Fit inside a box'], ['exact', 'Exact size (may stretch)']], 'fit');
    const pct = num(50, 1, 400), w = num(1200, 1, 12000), h = num(1200, 1, 12000);
    const pf = field('Percent', pct), wh = $('div', { class: 'two' }, field('Width (px)', w), field('Height (px)', h));
    const sync = () => { pf.style.display = mode.value === 'pct' ? '' : 'none'; wh.style.display = mode.value === 'pct' ? 'none' : ''; };
    mode.addEventListener('change', sync); sync();
    imageBatch(body, { options: [field('How', mode), pf, wh], action: 'Resize', ic: 'resize', suffix: '-resized', process: async (c, f) => {
      let W, H;
      if (mode.value === 'pct') { W = c.width * +pct.value / 100; H = c.height * +pct.value / 100; }
      else if (mode.value === 'fit') { const k = Math.min(+w.value / c.width, +h.value / c.height); W = c.width * k; H = c.height * k; }
      else { W = +w.value; H = +h.value; }
      if (!(W >= 1 && H >= 1)) throw new Error('Type a size of at least 1 pixel.');
      if (W > 12000 || H > 12000) throw new Error('That is too large. Keep each side under 12000 pixels.');
      const ext = sameExt(f); return { bytes: await encode(scaled(c, W, H), ext), ext };
    } });
  }
  function convertImage(body) {
    const fmt = sel([['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']], 'jpg');
    imageBatch(body, { options: [field('Convert to', fmt), hint('Reads JPG, PNG, WebP, GIF (first frame), BMP, SVG and AVIF.')], action: 'Convert', ic: 'swap', suffix: '', process: async (c) => ({ bytes: await encode(c, fmt.value), ext: fmt.value }) });
  }
  function rotateImage(body) {
    const how = sel([['90', 'Turn right'], ['270', 'Turn left'], ['180', 'Upside down'], ['h', 'Mirror left to right'], ['v', 'Mirror top to bottom']], '90');
    imageBatch(body, { options: [field('How', how)], action: 'Apply', ic: 'flip-horizontal', suffix: '-turned', process: async (c, f) => {
      const v = how.value, side = v === '90' || v === '270'; const o = $('canvas'); o.width = side ? c.height : c.width; o.height = side ? c.width : c.height;
      const x = o.getContext('2d'); x.translate(o.width / 2, o.height / 2);
      if (v === 'h') x.scale(-1, 1); else if (v === 'v') x.scale(1, -1); else x.rotate(+v * Math.PI / 180);
      x.drawImage(c, -c.width / 2, -c.height / 2); const ext = sameExt(f); return { bytes: await encode(o, ext), ext };
    } });
  }
  function watermarkImage(body) {
    const t = txt('© Your name'), pos = sel([['br', 'Bottom right'], ['bl', 'Bottom left'], ['c', 'Centre'], ['tile', 'Repeat all over']], 'br'), size = sel([['0.03', 'Small'], ['0.05', 'Medium'], ['0.09', 'Large']], '0.05'), op = sel([['0.3', 'Light'], ['0.6', 'Medium'], ['1', 'Solid']], '0.6'), col = $('input', { type: 'color', value: '#ffffff' });
    imageBatch(body, { options: [field('Text', t), field('Place', pos), $('div', { class: 'two' }, field('Size', size), field('Strength', op)), field('Colour', col)], action: 'Add watermark', ic: 'drop', suffix: '-marked', process: async (c, f) => {
      if (!t.value.trim()) throw new Error('Type the watermark text.');
      const x = c.getContext('2d'); let s = Math.max(12, Math.min(c.width, c.height) * +size.value * 1.4), m = s;
      x.font = `600 ${s}px -apple-system, "Segoe UI", Roboto, sans-serif`; x.fillStyle = col.value; x.globalAlpha = +op.value; x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = s / 8;
      let tw = x.measureText(t.value).width;
      if (pos.value !== 'tile' && tw + 2 * m > c.width) { const k = c.width / (tw + 2 * m); s *= k; m = s; x.font = `600 ${s}px -apple-system, "Segoe UI", Roboto, sans-serif`; tw = x.measureText(t.value).width; }
      if (pos.value === 'tile') { x.translate(c.width / 2, c.height / 2); x.rotate(-Math.PI / 6); const R = Math.hypot(c.width, c.height) / 2; for (let yy = -R; yy < R; yy += s * 4) for (let xx = -R; xx < R; xx += tw + s * 2) x.fillText(t.value, xx, yy); }
      else x.fillText(t.value, pos.value === 'br' ? c.width - tw - m : pos.value === 'bl' ? m : (c.width - tw) / 2, pos.value === 'c' ? c.height / 2 : c.height - m);
      const ext = sameExt(f); return { bytes: await encode(c, ext), ext };
    } });
  }
  function cleanPhoto(body) {
    imageBatch(body, { options: [hint('Phone photos can carry the place, date and phone model inside the file. This makes a fresh copy without any of it.')], action: 'Remove hidden data', ic: 'shield-check', suffix: '-clean', process: async (c, f) => { const ext = sameExt(f); return { bytes: await encode(c, ext, 0.95), ext }; }, done: (a, b, k) => `Done: ${k} clean cop${k > 1 ? 'ies' : 'y'}, with no place, date or camera details inside.` });
  }

  /** One-picture tools: pick a file, get a canvas to work on. */
  function oneImage(body, build) {
    const holder = $('div');
    const zone = dropzone({ accept: IMG, label: 'Select a picture', onFiles: async ([file]) => {
      holder.replaceChildren();
      try { const c = await loadCanvas(file); zone.style.display = 'none'; const w = workspace(holder); w.main.append($('div', { class: 'filebar' }, icon('image', 22), $('div', { class: 'fn' }, $('strong', {}, file.name), $('span', {}, `${c.width} x ${c.height} px, ${fmtSize(file.size)}`)), $('button', { class: 'btn ghost sm', onclick: () => { holder.replaceChildren(); zone.style.display = ''; zone.pick(); } }, 'Change'))); build({ ...w, c, file, name: baseName(file.name) }); }
      catch (e) { zone.style.display = ''; holder.replaceChildren($('div', { class: 'status show err' }, icon('x', 18), $('span', {}, e.message))); }
    } });
    body.append(zone, holder);
  }
  /** Crop box: drag to move, drag the corner to resize. */
  function cropper(host, c, ratio) {
    const box = $('div', { class: 'keep live', tabindex: '0', role: 'group', 'aria-label': 'Crop area. Arrow keys move it, plus and minus resize it.' }, $('span', { class: 'corner' }));
    const wrap = $('div', { class: 'croppv pic' }, c, box); host.append(wrap);
    let r, a = 0;
    const show = () => Object.assign(box.style, { left: r.x / c.width * 100 + '%', top: r.y / c.height * 100 + '%', width: r.w / c.width * 100 + '%', height: r.h / c.height * 100 + '%' });
    const setRatio = (v) => { a = v; let w = c.width * 0.86, h = a ? w / a : c.height * 0.86; if (h > c.height * 0.94) { h = c.height * 0.94; w = a ? h * a : w; } r = { x: (c.width - w) / 2, y: (c.height - h) / 2, w, h }; show(); };
    const move = (dx, dy, o) => { r.x = Math.max(0, Math.min(c.width - r.w, o.x + dx)); r.y = Math.max(0, Math.min(c.height - r.h, o.y + dy)); show(); };
    const size = (dw, dh, o) => { const min = Math.min(20, c.width, c.height); let w = Math.max(min, Math.min(c.width - o.x, o.w + dw)), h = a ? w / a : Math.max(min, Math.min(c.height - o.y, o.h + dh)); if (h > c.height - o.y) { h = c.height - o.y; if (a) w = h * a; } r.w = w; r.h = h; show(); };
    box.addEventListener('pointerdown', (e) => {
      e.preventDefault(); box.focus(); box.setPointerCapture(e.pointerId);
      const k = c.width / c.getBoundingClientRect().width, o = { ...r }, corner = e.target.className === 'corner';
      const mv = (v) => (corner ? size : move)((v.clientX - e.clientX) * k, (v.clientY - e.clientY) * k, o);
      const up = () => { box.removeEventListener('pointermove', mv); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up); };
      box.addEventListener('pointermove', mv); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    });
    box.addEventListener('keydown', (e) => { const s = c.width / 100, d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; if (d) { e.preventDefault(); move(...d, { ...r }); } else if ('+-='.includes(e.key)) { const q = e.key === '-' ? -s : s; size(q, q, { ...r }); } });
    setRatio(ratio || 0);
    return { setRatio, cut: (W, H) => { const o = $('canvas'); o.width = Math.max(1, Math.round(W || r.w)); o.height = Math.max(1, Math.round(H || r.h)); const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; if (W) x.drawImage(c, r.x, r.y, r.w, r.h, 0, 0, o.width, o.height); else x.drawImage(c, -Math.min(Math.round(r.x), c.width - o.width), -Math.min(Math.round(r.y), c.height - o.height)); return o; } };
  }
  function cropImage(body) {
    oneImage(body, ({ main, side, c, file, name }) => {
      const shape = sel([['0', 'Free'], ['1', 'Square (1:1)'], ['0.8', 'Portrait post (4:5)'], ['0.5625', 'Story (9:16)'], ['1.7777778', 'Wide (16:9)'], ['1.5', 'Photo (3:2)']], '0');
      const k = cropper(main, c); shape.addEventListener('change', () => k.setRatio(+shape.value));
      const status = statusBox(), btn = actionBtn('Crop picture', 'crop', () => run(btn, status, async () => { const ext = sameExt(file), o = k.cut(); download(await encode(o, ext), `${name}-cropped.${ext}`, MIME[ext]); return `Done: ${o.width} x ${o.height} px.`; }));
      side.append(group(field('Shape', shape), hint('Drag the box to move it. Drag its corner to resize it.')), btn, status);
    });
  }
  function passportPhoto(body) {
    oneImage(body, ({ main, side, c, name }) => {
      const kinds = { a: [35, 45, '35 x 45 mm (UK, EU, Nepal, Australia)'], b: [50.8, 50.8, '2 x 2 inch (USA, India passport)'], d: [50, 70, '50 x 70 mm (Canada)'], e: [33, 48, '33 x 48 mm (China)'], f: [25, 30, '25 x 30 mm (small ID)'] };
      const kind = sel(Object.entries(kinds).map(([v, x]) => [v, x[2]]), 'a'), paper = sel([['a4', 'A4 sheet'], ['photo', '4 x 6 inch photo paper'], ['one', 'One photo (JPG)']], 'a4');
      const k = cropper(main, c, 35 / 45); kind.addEventListener('change', () => { const [w, h] = kinds[kind.value]; k.setRatio(w / h); });
      const status = statusBox(), btn = actionBtn('Make photos', 'identification-card', () => run(btn, status, async () => {
        const [w, h] = kinds[kind.value], jpg = await encode(k.cut(w / 25.4 * 300, h / 25.4 * 300), 'jpg', 0.95);
        if (jpg[6] === 0x4a && jpg[7] === 0x46) { jpg[13] = 1; jpg[14] = jpg[16] = 1; jpg[15] = jpg[17] = 44; } // mark as 300 DPI
        if (paper.value === 'one') { download(jpg, `${name}-passport.jpg`, 'image/jpeg'); return 'Done: one photo at 300 DPI.'; }
        const doc = await L().PDFDocument.create(), img = await doc.embedJpg(jpg), mm = 72 / 25.4, W = w * mm, H = h * mm, g = 3 * mm, m = 5 * mm;
        const fit = (P) => [Math.floor((P[0] - 2 * m + g) / (W + g)), Math.floor((P[1] - 2 * m + g) / (H + g))];
        let P = paper.value === 'a4' ? SIZES.a4 : [288, 432]; const f1 = fit(P), f2 = fit([P[1], P[0]]); if (f2[0] * f2[1] > f1[0] * f1[1]) P = [P[1], P[0]];
        const [cols, rows] = fit(P), p = doc.addPage(P);
        for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) { const o = { x: m + q * (W + g), y: P[1] - m - H - r * (H + g), width: W, height: H }; p.drawImage(img, o); p.drawRectangle({ ...o, borderWidth: 0.3, borderColor: L().rgb(0.7, 0.7, 0.7) }); }
        download(await doc.save(), `${name}-passport.pdf`); return `Done: ${cols * rows} photos on one sheet. Print at 100% size, not "fit to page".`;
      }));
      side.append(group(field('Photo size', kind), field('Print on', paper), hint('This sets the size only. Check your country\'s rules for background, face size and expression.')), btn, status);
    });
  }
  function hideInImage(body) {
    oneImage(body, ({ main, side, c, file, name }) => {
      const how = sel([['black', 'Solid black (safest)'], ['pixel', 'Pixels'], ['blur', 'Blur']], 'black'), boxes = [];
      const view = $('canvas'); view.width = c.width; view.height = c.height; const x = view.getContext('2d');
      const wrap = $('div', { class: 'croppv pic draw' }, view); main.append(wrap);
      const draw = (tmp) => { x.clearRect(0, 0, view.width, view.height); x.drawImage(c, 0, 0); for (const b of tmp ? [...boxes, tmp] : boxes) {
        if (b.how === 'black') { x.fillStyle = '#000'; x.fillRect(b.x, b.y, b.w, b.h); continue; }
        if (b.w < 1 || b.h < 1) continue;
        const s = Math.max(b.w, b.h) / (b.how === 'pixel' ? 8 : 5), t = $('canvas'); t.width = Math.max(1, Math.round(b.w / s)); t.height = Math.max(1, Math.round(b.h / s)); t.getContext('2d').drawImage(c, b.x, b.y, b.w, b.h, 0, 0, t.width, t.height);
        x.clearRect(b.x, b.y, b.w, b.h); x.imageSmoothingEnabled = b.how === 'blur'; x.drawImage(t, b.x, b.y, b.w, b.h); x.imageSmoothingEnabled = true;
      } };
      draw(); let cur = null, s0;
      const at = (e) => { const r = view.getBoundingClientRect(); return [Math.max(0, Math.min(c.width, (e.clientX - r.left) * c.width / r.width)), Math.max(0, Math.min(c.height, (e.clientY - r.top) * c.height / r.height))]; };
      view.addEventListener('pointerdown', (e) => { e.preventDefault(); view.setPointerCapture(e.pointerId); s0 = at(e); cur = { x: s0[0], y: s0[1], w: 0, h: 0, how: how.value }; });
      view.addEventListener('pointermove', (e) => { if (!cur) return; const [a, b] = at(e); Object.assign(cur, { x: Math.min(a, s0[0]), y: Math.min(b, s0[1]), w: Math.abs(a - s0[0]), h: Math.abs(b - s0[1]) }); draw(cur); });
      view.addEventListener('pointerup', () => { if (cur && cur.w > 3 && cur.h > 3) { const X = Math.floor(cur.x), Y = Math.floor(cur.y); boxes.push({ ...cur, x: X, y: Y, w: Math.ceil(cur.x + cur.w) - X, h: Math.ceil(cur.y + cur.h) - Y }); } cur = null; draw(); }); view.addEventListener('pointercancel', () => { cur = null; draw(); });
      const status = statusBox(), btn = actionBtn('Save picture', 'download-simple', () => run(btn, status, async () => { if (!boxes.length) throw new Error('Drag over the part you want to hide first.'); const ext = sameExt(file); download(await encode(view, ext), `${name}-hidden.${ext}`, MIME[ext]); }));
      side.append(group(field('Hide with', how), hint('Drag over a face, number or address. For passwords and ID numbers use solid black: blur and pixels can sometimes be reversed.')), $('button', { class: 'btn ghost wide', onclick: () => { boxes.pop(); draw(); } }, icon('arrow-counter-clockwise', 18), 'Undo last'), btn, status);
    });
  }
  const hex = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  function pickColours(body) {
    oneImage(body, ({ main, side, c }) => {
      const sw = $('div', { class: 'swatches' }), ctx = c.getContext('2d', { willReadFrequently: true });
      const add = (h, front) => { const b = $('button', { class: 'sw', title: 'Copy ' + h, onclick: () => navigator.clipboard.writeText(h).then(() => { cheer('copy'); b.lastChild.textContent = 'Copied'; setTimeout(() => { b.lastChild.textContent = h; }, 900); }, () => {}) }, $('i', { style: `background:${h}` }), $('span', {}, h)); front ? sw.prepend(b) : sw.append(b); };
      const s = scaled(c, 80, 80 * c.height / c.width), d = s.getContext('2d').getImageData(0, 0, s.width, s.height).data, m = new Map();
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; const k = (d[i] >> 5) << 6 | (d[i + 1] >> 5) << 3 | d[i + 2] >> 5, v = m.get(k) || [0, 0, 0, 0]; v[0]++; v[1] += d[i]; v[2] += d[i + 1]; v[3] += d[i + 2]; m.set(k, v); }
      [...m.values()].sort((a, b) => b[0] - a[0]).slice(0, 8).forEach((v) => add(hex(...[1, 2, 3].map((i) => Math.round(v[i] / v[0])))));
      main.append($('div', { class: 'croppv pic draw' }, c));
      c.addEventListener('click', (e) => { const r = c.getBoundingClientRect(); const p = ctx.getImageData(Math.min(c.width - 1, Math.floor((e.clientX - r.left) * c.width / r.width)), Math.min(c.height - 1, Math.floor((e.clientY - r.top) * c.height / r.height)), 1, 1).data; add(hex(p[0], p[1], p[2]), true); });
      side.append(group(hint('These are the main colours. Click the picture to pick any other. Click a colour to copy its code.'), sw));
    });
  }
  function favicon(body) {
    oneImage(body, ({ main, side, c, name }) => {
      const k = cropper(main, c, 1), status = statusBox();
      const btn = actionBtn('Make icon pack', 'browser', () => run(btn, status, async () => {
        const png = {}; for (const s of [16, 32, 48, 180, 192, 512]) png[s] = await encode(k.cut(s, s), 'png');
        const small = [16, 32, 48], head = 6 + 16 * small.length, ico = new Uint8Array(head + small.reduce((a, s) => a + png[s].length, 0)), v = new DataView(ico.buffer);
        v.setUint16(2, 1, true); v.setUint16(4, small.length, true); let off = head;
        small.forEach((s, i) => { const p = 6 + i * 16; ico[p] = s; ico[p + 1] = s; v.setUint16(p + 4, 1, true); v.setUint16(p + 6, 32, true); v.setUint32(p + 8, png[s].length, true); v.setUint32(p + 12, off, true); ico.set(png[s], off); off += png[s].length; });
        const html = '<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n';
        download(zipSync({ 'favicon.ico': ico, 'icon-192.png': png[192], 'icon-512.png': png[512], 'apple-touch-icon.png': png[180], 'favicon-32.png': png[32], 'paste-in-head.html': new TextEncoder().encode(html) }), `${name}-icons.zip`, 'application/zip');
        return 'Done: favicon.ico, phone icons and the HTML to paste, in one .zip.';
      }));
      side.append(group(hint('Pick the square part of your logo. Simple shapes look best at small sizes.')), btn, status);
    });
  }
  function joinImages(body) {
    const files = [], status = statusBox(), ws = $('div', { style: 'display:none' });
    const dir = sel([['v', 'Top to bottom'], ['h', 'Side by side'], ['g', 'Grid']], 'v'), gap = num(0, 0, 200), bg = $('input', { type: 'color', value: '#ffffff' });
    const add = (fs) => { files.push(...fs.map((file) => ({ file, url: URL.createObjectURL(file) }))); list.redraw(); };
    const zone = dropzone({ accept: IMG, multiple: true, label: 'Select pictures', onFiles: add }), more = dropzone({ accept: IMG, multiple: true, label: 'Add more pictures', onFiles: add }); more.classList.add('slim');
    const list = fileList(files, () => { ws.style.display = files.length ? '' : 'none'; zone.style.display = files.length ? 'none' : ''; }, true), w = panel(ws);
    const btn = actionBtn('Join pictures', 'columns', () => run(btn, status, async () => {
      if (files.length < 2) throw new Error('Add at least two pictures.');
      const cs = []; for (const f of files) cs.push(await loadCanvas(f.file));
      const g = Math.max(0, +gap.value || 0), o = $('canvas'), x = o.getContext('2d'); const put = [];
      if (dir.value === 'v') { const W = Math.min(4000, Math.max(...cs.map((c) => c.width))); let y = 0; for (const c of cs) { const h = Math.round(c.height * W / c.width); put.push([c, 0, y, W, h]); y += h + g; } o.width = W; o.height = y - g; }
      else if (dir.value === 'h') { const H = Math.min(4000, Math.max(...cs.map((c) => c.height))); let X = 0; for (const c of cs) { const q = Math.round(c.width * H / c.height); put.push([c, X, 0, q, H]); X += q + g; } o.width = X - g; o.height = H; }
      else { const cols = Math.ceil(Math.sqrt(cs.length)), s = 900; cs.forEach((c, i) => { const k = Math.min(s / c.width, s / c.height), a = c.width * k, b = c.height * k; put.push([c, (i % cols) * (s + g) + (s - a) / 2, Math.floor(i / cols) * (s + g) + (s - b) / 2, a, b]); }); o.width = cols * (s + g) - g; o.height = Math.ceil(cs.length / cols) * (s + g) - g; }
      if (o.width > 16000 || o.height > 16000) throw new Error('The joined picture would be too large. Use fewer pictures, or make them smaller first.');
      x.fillStyle = bg.value; x.fillRect(0, 0, o.width, o.height); for (const p of put) x.drawImage(...p);
      download(await encode(o, 'jpg'), 'joined.jpg', 'image/jpeg'); return `Done: ${o.width} x ${o.height} px.`;
    }));
    w.main.append($('div', { class: 'card' }, list), more); w.side.append(group(field('Layout', dir), $('div', { class: 'two' }, field('Gap (px)', gap), field('Background', bg))), btn, status); body.append(zone, ws);
  }

  /* ================= audio and video ================= */
  function recorder(body, screen) {
    const w = panel(body), status = statusBox(), mic = check('Record my microphone too'), time = $('div', { class: 'clock' }, '0:00'), out = $('div');
    let rec = null, streams = [], tick, ac = null, gone = false;
    const free = () => { clearInterval(tick); streams.forEach((s) => s.getTracks().forEach((t) => t.stop())); streams = []; ac?.close(); ac = null; };
    onLeave(() => { gone = true; if (rec?.state === 'recording') { rec.onstop = null; rec.stop(); } free(); });
    const start = actionBtn('Start recording', screen ? 'monitor' : 'microphone', async () => {
      status.clear(); out.replaceChildren(); start.disabled = true;
      try {
        if (!window.MediaRecorder || (screen && !navigator.mediaDevices?.getDisplayMedia)) throw new Error(screen ? 'This browser cannot record the screen. Use Chrome, Edge or Firefox on a computer.' : 'This browser cannot record sound.');
        let stream;
        if (screen) {
          const d = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true }); streams.push(d); if (gone) { free(); return; } let audio = d.getAudioTracks();
          if (mic.input.checked) { const m = await navigator.mediaDevices.getUserMedia({ audio: true }); streams.push(m); ac = new AudioContext(); const dest = ac.createMediaStreamDestination(); for (const s of [d, m]) if (s.getAudioTracks().length) ac.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(dest); audio = dest.stream.getAudioTracks(); }
          stream = new MediaStream([...d.getVideoTracks(), ...audio]); d.getVideoTracks()[0].addEventListener('ended', () => { if (rec?.state === 'recording') rec.stop(); });
        } else { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); streams.push(stream); }
        if (gone) { free(); return; }
        const types = screen ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'] : ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
        const type = types.find((t) => MediaRecorder.isTypeSupported(t)); rec = new MediaRecorder(stream, type ? { mimeType: type } : {}); const parts = [];
        rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
        rec.onstop = () => {
          free(); start.style.display = ''; start.disabled = false; stop.style.display = 'none';
          const mt = (rec.mimeType || (screen ? 'video/webm' : 'audio/webm')).split(';')[0], b = new Blob(parts, { type: mt }), ext = mt.includes('mp4') ? (screen ? 'mp4' : 'm4a') : mt.includes('ogg') ? 'ogg' : 'webm';
          if (!b.size) return status.set('err', 'Nothing was recorded. Try again.');
          const u = URL.createObjectURL(b); onLeave(() => URL.revokeObjectURL(u));
          out.replaceChildren($(screen ? 'video' : 'audio', { controls: true, src: u, class: 'media' }));
          status.set('ok', `Recorded ${fmtSize(b.size)}.`, $('button', { class: 'btn sm', onclick: () => download(b, `${screen ? 'screen' : 'voice'}-recording.${ext}`) }, icon('download-simple', 16), 'Download'));
        };
        rec.start(1000); const t0 = Date.now(); start.style.display = 'none'; stop.style.display = '';
        const show = () => { const s = Math.floor((Date.now() - t0) / 1000); time.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }; show(); tick = setInterval(show, 500); status.set('info', 'Recording…');
      } catch (e) { free(); start.disabled = false; status.set('err', e.name === 'NotAllowedError' ? 'Permission was not given. Press Start again and allow it.' : e.name === 'NotFoundError' ? 'No microphone was found.' : e.message); }
    });
    const stop = actionBtn('Stop', 'stop', () => rec?.state === 'recording' && rec.stop()); stop.style.display = 'none';
    w.main.append($('div', { class: 'card pad-l' }, time, out)); w.side.append(group(screen ? mic : null, hint(screen ? 'Your browser asks which screen, window or tab to share. Stay on this page while recording.' : 'Your browser asks to use the microphone. The recording stays on this device until you download it.')), start, stop, status);
  }
  function wav(buf, a, b, fade) {
    const r = buf.sampleRate, s = Math.floor(a * r), len = Math.max(1, Math.floor(b * r) - s), ch = Math.min(2, buf.numberOfChannels), out = new DataView(new ArrayBuffer(44 + len * ch * 2));
    const str = (o, t) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); str(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, r, true); out.setUint32(28, r * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, len * ch * 2, true);
    const d = [...Array(ch)].map((_, i) => buf.getChannelData(i)), f = fade ? Math.min(r, len / 2) : 0;
    for (let i = 0, o = 44; i < len; i++) { const g = f ? Math.min(1, i / f, (len - 1 - i) / f) : 1; for (let c = 0; c < ch; c++, o += 2) out.setInt16(o, Math.max(-1, Math.min(1, (d[c][s + i] || 0) * g)) * 32767, true); }
    return new Uint8Array(out.buffer);
  }
  function trimAudio(body, fromVideo) {
    const holder = $('div'), zone = dropzone({ accept: fromVideo ? 'video/*' : 'audio/*,video/*', label: fromVideo ? 'Select a video' : 'Select a sound file', onFiles: async ([file]) => {
      holder.replaceChildren($('p', { class: 'hint center' }, 'Reading the sound…')); zone.style.display = 'none';
      try {
        let buf; try { buf = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await file.arrayBuffer()); } catch { throw new Error('No sound could be read from this file. It may have no sound, or a type this browser cannot open.'); }
        if (buf.numberOfChannels > 2) { const o = new OfflineAudioContext(2, buf.length, buf.sampleRate), q = o.createBufferSource(); q.buffer = buf; q.connect(o.destination); q.start(); buf = await o.startRendering(); } // surround to stereo
        holder.replaceChildren(); const w = workspace(holder), D = buf.duration, a = num(0, 0, D, 0.1), b = num(D.toFixed(2), 0, D, 0.1), fade = check('Fade in and out'), url = URL.createObjectURL(file), player = $('audio', { controls: true, src: url, class: 'media' }); onLeave(() => { player.pause(); URL.revokeObjectURL(url); });
        const cv = $('canvas', { class: 'wave' }); cv.width = 1000; cv.height = 160; const x = cv.getContext('2d'), d = buf.getChannelData(0), step = Math.max(1, Math.floor(d.length / 500));
        const peaks = [...Array(500)].map((_, i) => { let m = 0; for (let j = i * step, k = 0; k < step; k += 8) m = Math.max(m, Math.abs(d[j + k] || 0)); return m; });
        on([a, b], () => { const col = getComputedStyle(document.documentElement).getPropertyValue('--acc'); x.clearRect(0, 0, 1000, 160); peaks.forEach((p, i) => { const t = i / 500 * D; x.globalAlpha = t >= +a.value && t <= +b.value ? 1 : 0.25; x.fillStyle = col; const h = Math.max(2, p * 150); x.fillRect(i * 2, 80 - h / 2, 1.4, h); }); });
        const status = statusBox(), btn = actionBtn(fromVideo ? 'Save the sound' : 'Cut and save', 'waveform', () => run(btn, status, async () => { const s = +a.value, e = Math.min(D, +b.value); if (!(e > s && s >= 0)) throw new Error('The end must be after the start.'); const o = wav(buf, s, e, fade.input.checked); download(o, `${baseName(file.name)}-${fromVideo ? 'sound' : 'cut'}.wav`, 'audio/wav'); return `Done: ${(e - s).toFixed(1)} seconds, ${fmtSize(o.length)} WAV.`; }));
        w.main.append($('div', { class: 'card pad-l' }, $('strong', {}, file.name), cv, player)); w.side.append(group($('div', { class: 'two' }, field('Start (seconds)', a), field('End (seconds)', b)), fade, hint('Saved as WAV: full quality and opens everywhere, but bigger than MP3.')), btn, status);
      } catch (e) { zone.style.display = ''; holder.replaceChildren($('div', { class: 'status show err' }, icon('x', 18), $('span', {}, e.message))); }
    } }); body.append(zone, holder);
  }
  function videoToGif(body) {
    const holder = $('div'), zone = dropzone({ accept: 'video/*', label: 'Select a video', onFiles: ([file]) => {
      const url = URL.createObjectURL(file), v = $('video', { src: url, controls: true, muted: true, playsinline: true, class: 'media' }); v.muted = true; onLeave(() => URL.revokeObjectURL(url));
      v.addEventListener('error', () => { zone.style.display = ''; holder.replaceChildren($('div', { class: 'status show err' }, icon('x', 18), $('span', {}, 'This browser cannot play that video type. MP4 and WebM work best.'))); }, { once: true });
      zone.style.display = 'none'; holder.replaceChildren(); const w = workspace(holder), a = num(0, 0, 36000, 0.1), len = num(3, 0.5, 15, 0.5), wd = sel([['240', '240 px'], ['360', '360 px'], ['480', '480 px'], ['640', '640 px']], '360'), fps = sel([['8', '8 (small)'], ['12', '12'], ['15', '15 (smooth)']], '12'), status = statusBox();
      const btn = actionBtn('Make GIF', 'gif', () => run(btn, status, async (say) => {
        const { GIFEncoder, quantize, applyPalette } = await import('./vendor/gifenc.mjs'); v.pause();
        if (!v.videoWidth) throw new Error('The video is still loading. Try again in a moment.');
        const s = Math.max(0, +a.value || 0), end = Math.min(s + Math.min(15, Math.max(0.5, +len.value || 3)), Number.isFinite(v.duration) ? v.duration : Infinity), F = +fps.value, N = Math.floor((end - s) * F); if (N < 1) throw new Error('The start is after the end of the video.');
        const W = Math.min(+wd.value, v.videoWidth), H = Math.round(W * v.videoHeight / v.videoWidth), c = $('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }), gif = GIFEncoder();
        for (let i = 0; i < N; i++) {
          say(`Frame ${i + 1} of ${N}…`); const t = s + i / F + 0.001;
          await new Promise((res) => { const k = setTimeout(res, 3000); v.addEventListener('seeked', () => { clearTimeout(k); res(); }, { once: true }); v.currentTime = t; });
          x.drawImage(v, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data, p = quantize(d, 256); gif.writeFrame(applyPalette(d, p), W, H, { palette: p, delay: Math.round(1000 / F) });
        }
        gif.finish(); const o = gif.bytes(); download(o, `${baseName(file.name)}.gif`, 'image/gif'); return `Done: ${N} frames, ${fmtSize(o.length)}.`;
      }));
      w.main.append($('div', { class: 'card pad-l' }, v)); w.side.append(group($('div', { class: 'two' }, field('Start (seconds)', a), field('Length (max 15)', len)), $('div', { class: 'two' }, field('Width', wd), field('Frames per second', fps)), $('button', { class: 'btn ghost sm', onclick: () => { a.value = v.currentTime.toFixed(1); } }, 'Start from where the video is now')), btn, status);
    } }); body.append(zone, holder);
  }

  /* ================= text ================= */
  function wordCounter(body) {
    const w = panel(body), a = area('Type or paste your text here…', 'Text'), r = results(); w.main.append(a); w.side.append(r);
    on([a], () => { const t = a.value, seg = window.Intl?.Segmenter; const words = seg ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(t)].filter((s) => s.isWordLike).length : (t.match(/\S+/g) || []).length; const m = (s) => { const q = Math.ceil(s * 60); return q < 60 ? `${q} sec` : `${Math.floor(q / 60)} min ${q % 60} sec`; };
      r.set([['Words', nf(words)], ['Characters', nf([...t].length)], ['Without spaces', nf([...t.replace(/\s/g, '')].length)], ['Sentences', nf(t.split(/(?<=[.!?…]["'”’)\]]*)\s+|(?<=[。！？।॥])/u).filter((s) => /[\p{L}\p{N}]/u.test(s)).length)], ['Paragraphs', nf(t.split(/\n\s*\n/).filter((s) => s.trim()).length)], ['Reading time', m(words / 230)], ['Speaking time', m(words / 140)]]); });
  }
  /** Tools with one text in and one text out. */
  function textTool(body, { ph, options = [], fn, name = 'text.txt', sample = '' }) {
    const w = panel(body), a = area(ph, 'Your text', sample), o = outArea('Result'), status = statusBox(); a.classList.add('half'); o.classList.add('half');
    w.main.append(a, o); w.side.append(group(...options), copyBtn(() => o.value, 'Copy result'), saveText(() => o.value, name), status); let turn = 0;
    const go = async () => { const me = ++turn; if (!a.value) { o.value = ''; status.clear(); return; } try { const v = await fn(a.value); if (me !== turn) return; o.value = v; status.clear(); } catch (e) { if (me !== turn) return; o.value = ''; status.set('err', e.message); } };
    on([a, ...options.flatMap((x) => x.matches?.('input,select') ? [x] : [...(x.querySelectorAll?.('input,select') || [])])], go); return { a, o, go };
  }
  function caseConvert(body) {
    const k = sel([['u', 'UPPER CASE'], ['l', 'lower case'], ['t', 'Title Case'], ['s', 'Sentence case'], ['c', 'camelCase'], ['n', 'snake_case'], ['b', 'kebab-case (for links)']], 't');
    const words = (t) => t.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase().match(/[\p{L}\p{N}\p{M}\u200c\u200d]+/gu) || [], cap = (s) => s.charAt(0).toUpperCase() + s.slice(1), lines = (f) => (t) => t.split('\n').map(f).join('\n');
    const F = { u: (t) => t.toUpperCase(), l: (t) => t.toLowerCase(), t: (t) => t.toLowerCase().replace(/(^|[\s([{"“-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()), s: (t) => t.toLowerCase().replace(/(^[\s"'“‘(\[]*|[.!?]["'”’)\]]*\s+["'“‘(\[]*|\n[\s"'“‘(\[]*)(\p{L})/gu, (_, a, b) => a + b.toUpperCase()), c: lines((t) => words(t).map((v, i) => i ? cap(v) : v).join('')), n: lines((t) => words(t).join('_')), b: lines((t) => words(t).join('-')) };
    textTool(body, { ph: 'Type or paste your text here…', options: [field('Change to', k)], fn: (t) => F[k.value](t) });
  }
  function cleanLines(body) {
    const trim = check('Trim spaces', true), blank = check('Remove empty lines', true), dup = check('Remove repeated lines', true), sort = sel([['', 'Keep order'], ['az', 'A to Z'], ['za', 'Z to A'], ['num', 'Smallest number first'], ['mix', 'Shuffle']], ''), pre = check('Number the lines');
    textTool(body, { ph: 'One item per line…', options: [trim, blank, dup, field('Order', sort), pre], fn: (t) => {
      let l = t.split(/\r?\n/); if (trim.input.checked) l = l.map((s) => s.trim()); if (blank.input.checked) l = l.filter((s) => s.trim()); if (dup.input.checked) l = [...new Set(l)];
      if (sort.value === 'az' || sort.value === 'za') l.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); if (sort.value === 'za') l.reverse(); if (sort.value === 'num') { const v = (s) => { const m = s.match(/(?:(?<![\p{L}\p{N}])-)?(?:\d[\d,]*(?:\.\d+)?|(?<![\p{L}\p{N}])\.\d+)/u); return m ? parseFloat(m[0].replace(/,/g, '')) : Infinity; }; l.sort((a, b) => (v(a) > v(b)) - (v(a) < v(b))); } if (sort.value === 'mix') for (let i = l.length - 1; i > 0; i--) { const j = rand(i + 1); [l[i], l[j]] = [l[j], l[i]]; }
      return (pre.input.checked ? l.map((s, i) => `${i + 1}. ${s}`) : l).join('\n');
    } });
  }
  function findReplace(body) {
    const f = txt('', 'Find this'), r = txt('', 'Put this instead'), cs = check('Match capital letters');
    textTool(body, { ph: 'Paste your text here…', options: [field('Find', f), field('Replace with', r), cs], fn: (t) => f.value ? t.replace(new RegExp(f.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), cs.input.checked ? 'g' : 'gi'), () => r.value) : t });
  }
  function compareText(body) {
    const w = panel(body), a = area('First version…', 'First version'), b = area('Second version…', 'Second version'), out = $('div', { class: 'diff', 'aria-live': 'polite' }), r = results(); a.classList.add('half'); b.classList.add('half'); w.main.append($('div', { class: 'two' }, a, b), out); w.side.append(r, hint('Green lines were added, red lines were removed.'));
    const go = () => {
      const A = a.value ? a.value.split('\n') : [], B = b.value ? b.value.split('\n') : []; let s = 0; while (s < A.length && s < B.length && A[s] === B[s]) s++; let e = 0; while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
      const x = A.slice(s, A.length - e), y = B.slice(s, B.length - e); if (x.length * y.length > 6e7) { out.replaceChildren(hint('These texts are too different and too long to compare here.')); return r.set([]); }
      const ids = new Map(), num = (l) => { if (!ids.has(l)) ids.set(l, ids.size); return ids.get(l); }, X = Int32Array.from(x, num), Y = Int32Array.from(y, num), W = y.length, del1 = new Uint8Array(x.length * W); let below = new Uint32Array(W + 1), row = new Uint32Array(W + 1); for (let i = x.length - 1; i >= 0; i--) { for (let j = W - 1; j >= 0; j--) { if (X[i] === Y[j]) row[j] = below[j + 1] + 1; else if (below[j] >= row[j + 1]) { row[j] = below[j]; del1[i * W + j] = 1; } else row[j] = row[j + 1]; } [below, row] = [row, below]; }
      const o = A.slice(0, s).map((l) => [' ', l]); let i = 0, j = 0, add = 0, del = 0; while (i < x.length || j < y.length) { if (i < x.length && j < y.length && x[i] === y[j]) { o.push([' ', x[i++]]); j++; } else if (i < x.length && (j >= y.length || del1[i * W + j])) { o.push(['-', x[i++]]); del++; } else { o.push(['+', y[j++]]); add++; } }
      o.push(...A.slice(A.length - e).map((l) => [' ', l])); out.replaceChildren(...o.map(([k, l]) => $('div', { class: k === '+' ? 'add' : k === '-' ? 'del' : '' }, `${k} ${l}`))); r.set([['Result', add + del ? 'Different' : 'The same'], ['Lines added', add], ['Lines removed', del]]);
    }; const d = debounce(go); a.addEventListener('input', d); b.addEventListener('input', d); go();
  }
  function readAloud(body) {
    const w = panel(body), a = area('Paste text to hear it…', 'Text'), voice = sel([['', 'Loading voices…']]), rate = sel([['0.8', 'Slow'], ['1', 'Normal'], ['1.25', 'Fast'], ['1.6', 'Very fast']], '1'), status = statusBox(), S = window.speechSynthesis; let vs = [], stopNow = false, turn = 0;
    w.main.append(a); if (!S) { w.side.append(status); return status.set('err', 'This browser cannot read text aloud.'); }
    const fill = () => { vs = S.getVoices().filter((v) => v.localService); voice.replaceChildren(...(vs.length ? vs.map((v, i) => $('option', { value: i, selected: v.default || null }, `${v.name} (${v.lang})`)) : [$('option', { value: '' }, 'No voices on this device')])); }; fill(); S.addEventListener('voiceschanged', fill); onLeave(() => { stopNow = true; S.cancel(); S.removeEventListener('voiceschanged', fill); });
    const play = actionBtn('Read aloud', 'play', () => {
      if (!a.value.trim()) return status.set('err', 'Type or paste some text first.'); if (!vs.length) return status.set('err', 'This device has no built-in voices. Online voices are left out because they would send your text to a server.');
      S.cancel(); stopNow = false; const me = ++turn, parts = a.value.split(/(?<=[.!?…]["'”’)\]]*)\s+|(?<=[。！？।॥])|\n+/u).flatMap((s) => s.match(/\S[\s\S]{0,219}(?=\s|$)|\S[\s\S]{0,219}/g) || []); let i = 0; status.set('info', 'Reading…');
      const next = () => { if (stopNow || me !== turn) return; if (i >= parts.length) return status.set('ok', 'Finished.'); const u = new SpeechSynthesisUtterance(parts[i++]); u.voice = vs[+voice.value || 0]; u.lang = u.voice.lang; u.rate = +rate.value; u.onend = next; u.onerror = (e) => { if (!stopNow && me === turn) status.set('err', 'The voice stopped: ' + e.error); }; S.speak(u); }; next();
    });
    w.side.append(group(field('Voice', voice), field('Speed', rate), hint('Only voices built into your device are listed, so your text is not sent anywhere.')), play, $('button', { class: 'btn ghost wide', onclick: () => { stopNow = true; S.cancel(); status.clear(); } }, icon('stop', 18), 'Stop'), status);
  }
  function markdown(body) {
    const w = panel(body), a = area('Write Markdown here…', 'Markdown', '# Hello\n\nWrite **bold**, *italic* and [links](https://example.com).\n\n- One\n- Two'), v = $('div', { class: 'card md', 'aria-label': 'Preview' }), status = statusBox(); a.classList.add('half'); let html = ''; w.main.append(a, v);
    Promise.all([import('./vendor/marked.mjs'), import('./vendor/purify.mjs')]).then(([{ marked }, { default: P }]) => on([a], () => { html = P.sanitize(marked.parse(a.value), { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input', 'img', 'picture', 'source', 'video', 'audio', 'track'], FORBID_ATTR: ['style', 'class', 'id', 'background', 'poster', 'src', 'srcset'] }); v.innerHTML = html; v.querySelectorAll('a').forEach((x) => { x.target = '_blank'; x.rel = 'noopener noreferrer'; }); }), () => status.set('err', 'Could not load this tool. Check your connection and try again.'));
    w.side.append(copyBtn(() => html, 'Copy HTML'), saveText(() => `<!DOCTYPE html>\n<meta charset="utf-8">\n<style>body{font:17px/1.6 system-ui,sans-serif;max-width:42em;margin:3em auto;padding:0 1em}</style>\n${html}`, 'page.html', 'text/html'), hint('Pictures are not shown, because loading them would contact other websites.'), status);
  }
  function lorem(body) {
    const w = panel(body), k = sel([['p', 'Paragraphs'], ['s', 'Sentences'], ['w', 'Words']], 'p'), c = num(3, 1, 500), o = outArea('Filler text'); const W = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'.split(' ');
    const ws = (q) => [...Array(q)].map(() => W[rand(W.length)]), s = () => { const t = ws(6 + rand(9)).join(' '); return t[0].toUpperCase() + t.slice(1) + '.'; }, p = () => [...Array(3 + rand(4))].map(s).join(' ');
    w.main.append(o); w.side.append(group(field('Make', k), field('How many', c)), copyBtn(() => o.value)); on([k, c], () => { const q = Math.max(1, Math.min(500, +c.value | 0)); o.value = k.value === 'w' ? ws(q).join(' ') : [...Array(q)].map(k.value === 's' ? s : p).join(k.value === 's' ? ' ' : '\n\n'); });
  }

  /* ================= business ================= */
  function invoice(body) {
    const w = panel(body), ta = (ph, v = '') => { const t = $('textarea', { class: 'lines', placeholder: ph }); t.value = v; return t; }, day = (d) => { const x = new Date(Date.now() + d * 864e5); return new Date(x - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
    let mine = ''; try { mine = localStorage.getItem('invoice-from') || ''; } catch { /* private mode */ }
    const kind = sel([['INVOICE', 'Invoice'], ['QUOTE', 'Quote'], ['RECEIPT', 'Receipt']], 'INVOICE'), from = ta('Your name or business\nAddress\nEmail', mine), to = ta('Client name\nAddress'), no = txt('INV-001'), d1 = $('input', { type: 'date', value: day(0) }), d2 = $('input', { type: 'date', value: day(14) }), cur = $('input', { type: 'text', value: 'USD', maxlength: 5 }), tax = num(0, 0, 100, 0.1), disc = num(0, 0, 100, 0.1), note = ta('How to pay, thank-you note…'), rows = $('div', { class: 'items' }), total = $('strong', { class: 'grand' }), remember = check('Remember my details on this device', !!mine);
    let logo = null; const pick = dropzone({ accept: 'image/*', label: 'Add logo (optional)', onFiles: async ([f]) => { try { const c = await loadCanvas(f), k = Math.min(1, 600 / Math.max(c.width, c.height)); logo = { png: await encode(scaled(c, c.width * k, c.height * k), 'png'), w: c.width, h: c.height }; pick.lastChild.textContent = f.name; } catch (e) { alert(e.message); } } }); pick.classList.add('slim');
    const rnd = (x) => Math.round(+x.toFixed(6)), cents = (v) => rnd((+v || 0) * 100), money = (c) => `${cur.value.trim()} ${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
    const read = () => [...rows.children].map((r) => { const [a, q, p] = r.querySelectorAll('input'); return { a: a.value.trim(), q: +q.value || 0, p: cents(p.value), t: rnd((+q.value || 0) * cents(p.value)) }; }).filter((r) => r.a || r.t);
    const sums = () => { const sub = read().reduce((s, r) => s + r.t, 0), d = rnd(sub * (+disc.value || 0) / 100), t = rnd((sub - d) * (+tax.value || 0) / 100); return { sub, d, t, all: sub - d + t }; }, upd = () => { total.textContent = money(sums().all); };
    const addRow = (n1 = '', q = 1, p = '') => { const r = $('div', { class: 'item' }, $('input', { type: 'text', placeholder: 'What you did or sold', value: n1, 'aria-label': 'Item' }), $('input', { type: 'number', value: q, min: 0, step: 'any', 'aria-label': 'Quantity' }), $('input', { type: 'number', value: p, min: 0, step: '0.01', placeholder: 'Price', 'aria-label': 'Price each' }), $('button', { class: 'ib', type: 'button', 'aria-label': 'Remove item', onclick: () => { r.remove(); upd(); } }, icon('x', 16))); rows.append(r); upd(); }; addRow();
    const status = statusBox(), btn = actionBtn('Download PDF', 'receipt', () => run(btn, status, async () => {
      const items = read(); if (!from.value.trim()) throw new Error('Type your name or business first.'); if (!items.length) throw new Error('Add at least one item.');
      if (+disc.value < 0 || +disc.value > 100 || +tax.value < 0 || +tax.value > 100) throw new Error('Discount and tax must be between 0 and 100.'); if (items.some((i) => i.q < 0 || i.p < 0)) throw new Error('Quantity and price cannot be negative.');
      try { remember.input.checked ? localStorage.setItem('invoice-from', from.value) : localStorage.removeItem('invoice-from'); } catch { /* private mode */ }
      const doc = await L().PDFDocument.create(), R = await doc.embedFont(L().StandardFonts.Helvetica), B = await doc.embedFont(L().StandardFonts.HelveticaBold), ink = L().rgb(0.11, 0.11, 0.12), mut = L().rgb(0.43, 0.43, 0.45), [W, H] = SIZES.a4, m = 50; let p = doc.addPage([W, H]), y = H - m;
      const put = async (t, x, yy, s, f = R, c = ink, right) => { if (!t) return; if (canEncode(f, t)) p.drawText(t, { x: right ? x - f.widthOfTextAtSize(t, s) : x, y: yy, size: s, font: f, color: c }); else { const i = await textPng(t, s, c === mut ? '#6e6e73' : '#1d1d1f', 'sans-serif', f === B ? 'bold' : ''); p.drawImage(await doc.embedPng(i.bytes), { x: right ? x - i.w : x - 2, y: yy - s * 0.3, width: i.w, height: i.h }); } };
      const mc = $('canvas').getContext('2d'), wid = (t, s, f) => { if (canEncode(f, t)) return f.widthOfTextAtSize(t, s); mc.font = `${s}px sans-serif`; return mc.measureText(t).width; };
      const wrap = (t, s, max) => t.split('\n').flatMap((l) => { const o = []; let c = ''; for (const x of l.split(' ')) { let q = x; if (c && wid(`${c} ${q}`, s, R) > max) { o.push(c); c = ''; } while (wid(q, s, R) > max && q.length > 1) { let k = q.length - 1; while (k > 1 && wid(q.slice(0, k), s, R) > max) k--; o.push(q.slice(0, k)); q = q.slice(k); } c = c ? `${c} ${q}` : q; } o.push(c); return o; });
      const room = (h) => { if (y - h < m) { p = doc.addPage([W, H]); y = H - m; } };
      if (logo) { const k = Math.min(130 / logo.w, 60 / logo.h); p.drawImage(await doc.embedPng(logo.png), { x: m, y: y - logo.h * k, width: logo.w * k, height: logo.h * k }); }
      await put(kind.value, W - m, y - 20, 24, B, ink, true); await put(no.value, W - m, y - 38, 11, R, mut, true); y -= 88;
      let yl = y, yr = y; await put('From', m, yl, 9, B, mut); await put(kind.value === 'RECEIPT' ? 'Received from' : 'To', W / 2, yr, 9, B, mut); for (const l of wrap(from.value.trim(), 10.5, W / 2 - m - 20)) await put(l, m, yl -= 15, 10.5); for (const l of wrap(to.value.trim(), 10.5, W / 2 - m)) await put(l, W / 2, yr -= 15, 10.5);
      y = Math.min(yl, yr) - 30; room(120); await put(`Date: ${d1.value}`, m, y, 10.5); if (kind.value !== 'RECEIPT') await put(`${kind.value === 'QUOTE' ? 'Valid until' : 'Due'}: ${d2.value}`, W / 2, y, 10.5); y -= 34;
      const head = async () => { await put('Item', m, y, 9, B, mut); await put('Qty', 350, y, 9, B, mut, true); await put('Price', 440, y, 9, B, mut, true); await put('Total', W - m, y, 9, B, mut, true); y -= 8; p.drawLine({ start: { x: m, y }, end: { x: W - m, y }, thickness: 0.7, color: L().rgb(0.82, 0.82, 0.84) }); y -= 18; }; await head();
      const plain = (c) => money(c).slice(cur.value.trim().length).trim();
      for (const it of items) { const ls = wrap(it.a || '-', 10.5, 250); if (y - ls.length * 14 < m) { p = doc.addPage([W, H]); y = H - m; await head(); } await put(String(it.q), 350, y, 10.5, R, ink, true); await put(plain(it.p), 440, y, 10.5, R, ink, true); await put(plain(it.t), W - m, y, 10.5, R, ink, true); for (const l of ls) { await put(l, m, y, 10.5); y -= 14; } y -= 8; }
      const s = sums(); room(110); y -= 6; for (const [k, v, big] of [['Subtotal', s.sub], ...(s.d ? [[`Discount (${+disc.value}%)`, -s.d]] : []), ...(s.t ? [[`Tax (${+tax.value}%)`, s.t]] : []), [kind.value === 'RECEIPT' ? 'Paid' : 'Total', s.all, true]]) { await put(k, 330, y, big ? 13 : 10.5, big ? B : R, big ? ink : mut); await put(money(v), W - m, y, big ? 13 : 10.5, big ? B : R, ink, true); y -= big ? 26 : 18; }
      if (note.value.trim()) { y -= 16; for (const l of wrap(note.value.trim(), 10, W - 2 * m)) { room(16); await put(l, m, y, 10, R, mut); y -= 14; } }
      doc.setTitle(`${kind.value} ${no.value}`); download(await doc.save(), `${(no.value || 'invoice').replace(/[^\w-]+/g, '-')}.pdf`); return `Done: ${money(s.all)}.`;
    }));
    w.main.append($('div', { class: 'card pad-l form' }, pick, $('div', { class: 'two' }, field('From', from), field('To', to)), $('div', { class: 'lab' }, 'Items: name, quantity, price each'), rows, $('button', { class: 'btn ghost sm', type: 'button', onclick: () => addRow() }, icon('plus', 16), 'Add item'), field('Note', note)));
    w.side.append(group(field('Type', kind), $('div', { class: 'two' }, field('Number', no), field('Currency', cur)), $('div', { class: 'two' }, field('Date', d1), field('Due or valid until', d2)), $('div', { class: 'two' }, field('Discount %', disc), field('Tax %', tax)), remember), $('div', { class: 'res main' }, $('span', {}, 'Total'), total), btn, status); rows.addEventListener('input', upd); on([cur, tax, disc], upd);
  }
  function qrCode(body) {
    const w = panel(body), kind = sel([['t', 'Link or text'], ['w', 'Wi-Fi login'], ['e', 'Email'], ['p', 'Phone number']], 't'), t = txt('https://', 'Link or text'), ssid = txt('', 'Network name'), pw = txt('', 'Password'), fg = $('input', { type: 'color', value: '#111111' }), bg = $('input', { type: 'color', value: '#ffffff' }), c = $('canvas', { class: 'qr', role: 'img', 'aria-label': 'QR code' }), status = statusBox(), tf = field('Content', t), wf = $('div', { class: 'grp' }, field('Wi-Fi name', ssid), field('Wi-Fi password', pw)); let q = null;
    const esc = (s) => s.replace(/([\\;,:"])/g, '\\$1'), val = () => ({ t: t.value, e: 'mailto:' + t.value.trim(), p: 'tel:' + t.value.replace(/[^\d+]/g, ''), w: `WIFI:T:${pw.value ? 'WPA' : 'nopass'};S:${esc(ssid.value)};${pw.value ? `P:${esc(pw.value)};` : ''};` })[kind.value];
    w.main.append($('div', { class: 'card pad-l center' }, c));
    const save = (type) => { if (!q) return status.set('err', 'Type something first.'); if (type === 'png') return canvasBlob(c, 'image/png').then((b) => download(b, 'qr-code.png')); const N = q.getModuleCount(); let d = ''; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`; download(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N + 8} ${N + 8}" shape-rendering="crispEdges"><path fill="${bg.value}" d="M0 0h${N + 8}v${N + 8}H0z"/><path fill="${fg.value}" d="${d}"/></svg>`], { type: 'image/svg+xml' }), 'qr-code.svg'); };
    w.side.append(group(field('Type', kind), tf, wf, $('div', { class: 'two' }, field('Code colour', fg), field('Background', bg)), hint('The code holds your content itself, so it never expires. Keep strong contrast, and test it with your phone before you print.')), actionBtn('Download PNG', 'download-simple', () => save('png')), $('button', { class: 'btn ghost wide', onclick: () => save('svg') }, 'Download SVG (for print)'), status);
    kind.addEventListener('change', () => { if (kind.value !== 't' && t.value === 'https://') t.value = ''; });
    import('./vendor/qrcode.mjs').then(({ qrcode }) => { const u8 = (s) => [...new TextEncoder().encode(s)]; qrcode.stringToBytes = u8; on([kind, t, ssid, pw, fg, bg], () => {
      tf.style.display = kind.value === 'w' ? 'none' : ''; wf.style.display = kind.value === 'w' ? '' : 'none'; const v = val(), empty = kind.value === 'w' ? !ssid.value : kind.value === 'p' ? !/\d/.test(t.value) : !t.value.trim(); q = null; status.clear(); c.style.visibility = empty ? 'hidden' : ''; if (empty) return;
      try { const k = qrcode(0, 'M'); k.addData(v, 'Byte'); k.make(); q = k; } catch { c.style.visibility = 'hidden'; return status.set('err', 'That is too much text for one QR code. Make it shorter.'); }
      const N = q.getModuleCount(), s = Math.max(4, Math.floor(1000 / (N + 8))); c.width = c.height = s * (N + 8); const x = c.getContext('2d'); x.fillStyle = bg.value; x.fillRect(0, 0, c.width, c.width); x.fillStyle = fg.value; for (let y = 0; y < N; y++) for (let i = 0; i < N; i++) if (q.isDark(y, i)) x.fillRect((i + 4) * s, (y + 4) * s, s, s);
    }); }, () => status.set('err', 'Could not load this tool. Check your connection and try again.'));
  }
  function barcode(body) {
    const w = panel(body), t = txt('ABC-12345'), k = sel([['CODE128', 'Code 128 (letters and numbers)'], ['EAN13', 'EAN-13 (shop products)'], ['UPC', 'UPC-A (US products)'], ['CODE39', 'Code 39'], ['ITF14', 'ITF-14 (boxes)']], 'CODE128'), c = $('canvas', { class: 'qr', role: 'img', 'aria-label': 'Barcode' }), status = statusBox(); let good = false; w.main.append($('div', { class: 'card pad-l center' }, c));
    const btn = actionBtn('Download PNG', 'download-simple', async () => { if (good) download(await canvasBlob(c, 'image/png'), 'barcode.png'); }); w.side.append(group(field('Type', k), field('Content', t), hint('EAN and UPC numbers for shops must be bought from GS1. This tool only draws the bars.')), btn, status);
    loadScript('vendor/barcode.js').then(() => on([t, k], () => { good = false; try { window.JsBarcode(c, t.value, { format: k.value, width: 4, height: 180, fontSize: 32, margin: 24, valid: (v) => { good = v; } }); } catch { good = false; } c.style.visibility = good ? '' : 'hidden'; good ? status.clear() : status.set('err', { EAN13: 'EAN-13 needs 12 or 13 digits, with a correct last digit.', UPC: 'UPC-A needs 11 or 12 digits, with a correct last digit.', ITF14: 'ITF-14 needs 13 or 14 digits, with a correct last digit.' }[k.value] || 'This type cannot hold that text.'); }), (e) => status.set('err', e.message));
  }
  function parseCsv(t, sep) { const out = []; let r = [], c = '', q = false; t = t.replace(/^\uFEFF/, ''); for (let i = 0; i < t.length; i++) { const h = t[i]; if (q) { if (h === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += h; } else if (h === '"' && c === '') q = true; else if (h === sep) { r.push(c); c = ''; } else if (h === '\n' || h === '\r') { if (h === '\r' && t[i + 1] === '\n') i++; r.push(c); out.push(r); r = []; c = ''; } else c += h; } if (q) throw new Error('A quote (") is opened but never closed.'); if (c || r.length) { r.push(c); out.push(r); } return out.filter((x) => x.length > 1 || x[0] !== ''); }
  function csvJson(body) {
    const dir = sel([['cj', 'CSV to JSON'], ['jc', 'JSON to CSV']], 'cj'), sep = sel([[',', 'Comma'], [';', 'Semicolon'], ['\t', 'Tab']], ',');
    textTool(body, { ph: 'Paste CSV or JSON here…', sample: 'name,city\nAsha,Tokyo\nLeo,"Paris, France"', name: 'converted.txt', options: [field('Convert', dir), field('Columns split by', sep)], fn: (t) => {
      if (dir.value === 'cj') { const [h, ...r] = parseCsv(t, sep.value); if (h && new Set(h).size !== h.length) throw new Error('Two columns have the same name. Rename one first.'); const x = r.findIndex((v) => v.length > h.length); if (x >= 0) throw new Error(`Data row ${x + 1} has more columns than the first row.`); return JSON.stringify(r.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i] ?? '']))), null, 2); }
      let j; try { j = JSON.parse(t); } catch (e) { throw new Error('That is not valid JSON: ' + e.message); } if (!Array.isArray(j)) j = [j]; if (!j.every((x) => x && typeof x === 'object' && !Array.isArray(x))) throw new Error('The JSON must be a list of objects, like [{"name":"Asha"}].');
      const h = [...new Set(j.flatMap(Object.keys))], c = (v) => { v = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return v.includes('"') || v.includes(sep.value) || /[\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }; return [h, ...j.map((x) => h.map((k) => x[k]))].map((r) => r.map(c).join(sep.value)).join('\n');
    } });
  }

  /* ================= files and security ================= */
  /** Unbiased random whole number below `max`. */
  function rand(max) { const lim = Math.floor(2 ** 32 / max) * max, b = new Uint32Array(1); do crypto.getRandomValues(b); while (b[0] >= lim); return b[0] % max; }
  function zipFiles(body) {
    const files = [], status = statusBox(), ws = $('div', { style: 'display:none' }), name = txt('files'); const add = (fs) => { files.push(...fs.map((file) => ({ file }))); list.redraw(); }; const zone = dropzone({ accept: '', multiple: true, label: 'Select files', onFiles: add }), more = dropzone({ accept: '', multiple: true, label: 'Add more files', onFiles: add }); more.classList.add('slim');
    const list = fileList(files, () => { ws.style.display = files.length ? '' : 'none'; zone.style.display = files.length ? 'none' : ''; }), w = panel(ws);
    const btn = actionBtn('Make ZIP', 'file-zip', () => run(btn, status, async () => { const m = Object.create(null); let a = 0; for (const { file: f } of files) { let k = f.name, i = 1; while (Object.hasOwn(m, k)) k = `${baseName(f.name)}-${i++}${(f.name.match(/\.[^.]+$/) || [''])[0]}`; m[k] = await blobBytes(f); a += f.size; } const o = zipSync(m, { level: 6 }); download(o, `${name.value.trim() || 'files'}.zip`, 'application/zip'); return `Done: ${files.length} file${files.length > 1 ? 's' : ''}, ${fmtSize(a)} to ${fmtSize(o.length)}.`; }));
    w.main.append($('div', { class: 'card' }, list), more); w.side.append(group(field('ZIP name', name)), btn, status); body.append(zone, ws);
  }
  /** Reads the ZIP's own file list: finds password locks, and the checksum each file should have. */
  const zipCheck = (b) => {
    const v = new DataView(b.buffer, b.byteOffset, b.length), m = new Map(); let e = b.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) return m;
    let o = v.getUint32(e + 16, true);
    while (o + 46 <= b.length && v.getUint32(o, true) === 0x02014b50) {
      const n = v.getUint16(o + 28, true), f = v.getUint16(o + 8, true), k = b.subarray(o + 46, o + 46 + n);
      if (f & 1) throw new Error('This ZIP is locked with a password. This tool cannot open locked ZIP files.');
      m.set(f & 2048 ? new TextDecoder().decode(k) : [...k].map((c) => String.fromCharCode(c)).join(''), v.getUint32(o + 16, true));
      o += 46 + n + v.getUint16(o + 30, true) + v.getUint16(o + 32, true);
    }
    return m;
  };
  const crc32 = (b) => { let c = -1; for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  function unzipFiles(body) {
    const status = statusBox(), out = $('div'); body.append(dropzone({ accept: '.zip,application/zip,application/x-zip-compressed', label: 'Select a ZIP file', onFiles: async ([f]) => {
      out.replaceChildren(); status.set('info', 'Opening…'); try {
        const bytes = await blobBytes(f); let total = 0; unzipSync(bytes, { filter: (e) => { total += Math.max(e.size, e.originalSize); return false; } }); if (total > 1e9) throw new Error(`This ZIP opens to ${fmtSize(total)}, which is too large for a browser.`);
        const sums = zipCheck(bytes), e = Object.entries(unzipSync(bytes)).filter(([k]) => !k.endsWith('/')); status.set('ok', `${e.length} file${e.length === 1 ? '' : 's'} inside ${f.name}.`);
        out.append($('div', { class: 'card' }, $('ul', { class: 'files' }, e.map(([k, b]) => $('li', {}, $('span', { class: 'nm', title: k }, k), $('span', { class: 'sz' }, fmtSize(b.length)), $('button', { class: 'ib', 'aria-label': `Download ${k}`, title: 'Download', onclick: () => sums.has(k) && sums.get(k) !== crc32(b) ? status.set('err', `"${k}" is damaged inside the ZIP, so it was not saved.`) : download(b, k.split('/').pop(), 'application/octet-stream') }, icon('download-simple', 16)))))));
      } catch (e) { status.set('err', /too large|is locked/.test(e.message) ? e.message : 'This ZIP could not be opened. It may be damaged, or another type such as RAR.'); }
    } }), status, out);
  }
  const MAGIC = new TextEncoder().encode('LOCKBOX1');
  const deriveKey = async (pw, salt) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  function lockFile(body) {
    const holder = $('div'), zone = dropzone({ accept: '', label: 'Select a file', onFiles: async ([f]) => {
      const head = new Uint8Array(await f.slice(0, 8).arrayBuffer()), locked = MAGIC.every((b, i) => head[i] === b), pw = $('input', { type: 'password', autocomplete: 'new-password' }), pw2 = $('input', { type: 'password', autocomplete: 'new-password' }), status = statusBox(); zone.style.display = 'none'; holder.replaceChildren(); const w = workspace(holder);
      const btn = actionBtn(locked ? 'Unlock file' : 'Lock file', locked ? 'lock-open' : 'lock', () => run(btn, status, async () => {
        const data = await blobBytes(f);
        if (locked) { let o; try { o = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(24, 36) }, await deriveKey(pw.value, data.slice(8, 24)), data.slice(36)); } catch { throw new Error('Wrong pass phrase, or the file is damaged.'); } download(new Uint8Array(o), f.name.replace(/\.locked$/, ''), 'application/octet-stream'); return 'Done: the original file is back.'; }
        if (pw.value.length < 8) throw new Error('Use at least 8 characters. Longer is safer.'); if (pw.value !== pw2.value) throw new Error('The two are not the same.');
        const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deriveKey(pw.value, salt), data)), o = new Uint8Array(36 + enc.length); o.set(MAGIC); o.set(salt, 8); o.set(iv, 24); o.set(enc, 36); download(o, f.name + '.locked', 'application/octet-stream'); return 'Done. Open the .locked file with this same tool to get it back.';
      }));
      w.main.append($('div', { class: 'filebar' }, icon(locked ? 'lock' : 'package', 22), $('div', { class: 'fn' }, $('strong', {}, f.name), $('span', {}, fmtSize(f.size))), $('button', { class: 'btn ghost sm', onclick: () => { holder.replaceChildren(); zone.style.display = ''; zone.pick(); } }, 'Change')));
      w.side.append(group(field('Password', pw), locked ? null : field('Type it again', pw2), locked ? null : hint('If you forget it, nobody can open the file again, not even us. Keep the original until you have tested the locked copy.')), btn, status);
    } }); body.append(zone, holder);
  }
  function passwordGen(body) {
    const w = panel(body), kind = sel([['r', 'Random characters'], ['p', 'PIN (numbers)']], 'r'), len = $('input', { type: 'range', min: 4, max: 64, value: 20 }), lab = $('span'), up = check('Capital letters', true), dg = check('Numbers', true), sy = check('Symbols', true), clear = check('Leave out look-alikes (l, 1, O, 0)', true), o = $('output', { class: 'bigout' }), r = results(); w.main.append($('div', { class: 'card pad-l' }, o), r);
    const go = () => {
      lab.textContent = `Length: ${len.value}`; let sets = kind.value === 'p' ? ['0123456789'] : ['abcdefghijklmnopqrstuvwxyz', up.input.checked && 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', dg.input.checked && '0123456789', sy.input.checked && '!@#$%^&*-_=+?'].filter(Boolean); if (clear.input.checked && kind.value !== 'p') sets = sets.map((s) => s.replace(/[lI1O0o]/g, '')); [up, dg, sy, clear].forEach((c) => { c.style.display = kind.value === 'p' ? 'none' : ''; });
      const all = sets.join(''), N = +len.value; let s; do s = [...Array(N)].map(() => all[rand(all.length)]).join(''); while (!sets.every((x) => [...x].some((c) => s.includes(c)))); o.textContent = s; const bits = Math.floor(N * Math.log2(all.length)); r.set([['Strength', bits < 40 ? 'Weak' : bits < 70 ? 'Fair' : bits < 100 ? 'Strong' : 'Very strong'], ['Bits of randomness', bits]]);
    }; w.side.append(group(field('Kind', kind), $('label', { class: 'f' }, lab, len), up, dg, sy, clear), actionBtn('Make another', 'arrow-clockwise', go), copyBtn(() => o.textContent)); on([kind, len, up.input, dg.input, sy.input, clear.input], go);
  }

  /* ================= developer ================= */
  const b64e = (u) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
  const b64d = (t) => { try { return Uint8Array.from(atob(t.trim().replace(/^data:[^,]*;base64,/i, '').replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)); } catch { throw new Error('That is not valid Base64.'); } };
  const asText = (u) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(u); } catch { throw new Error('This holds a file, not text.'); } };
  /** JSON.parse that keeps very large numbers exactly as written (where the browser supports it). */
  const readJson = (t) => JSON.parse(t.replace(/^\uFEFF/, ''), (k, v, c) => typeof v === 'number' && c?.source && JSON.rawJSON && String(v) !== c.source ? JSON.rawJSON(c.source) : v);
  function jsonTool(body) { const k = sel([['2', 'Tidy (2 spaces)'], ['4', 'Tidy (4 spaces)'], ['0', 'Smallest']], '2'), s = check('Sort names A to Z'); const so = (v) => Array.isArray(v) ? v.map(so) : v && typeof v === 'object' && !JSON.isRawJSON?.(v) ? Object.fromEntries(Object.keys(v).sort().map((q) => [q, so(v[q])])) : v; textTool(body, { ph: 'Paste JSON here…', name: 'data.json', sample: '{"name":"Asha","tags":["a","b"]}', options: [field('Format', k), s], fn: (t) => { let v; try { v = readJson(t); } catch (e) { throw new Error('Not valid JSON: ' + e.message); } return JSON.stringify(s.input.checked ? so(v) : v, null, +k.value); } }); }
  function base64(body) { const k = sel([['e', 'Text to Base64'], ['d', 'Base64 to text']], 'e'); const t = textTool(body, { ph: 'Text or Base64…', options: [field('Convert', k)], fn: (v) => k.value === 'e' ? b64e(new TextEncoder().encode(v)) : asText(b64d(v)) }); const z = dropzone({ accept: '', label: 'Or turn a small file into a data link', onFiles: async ([f]) => { if (f.size > 5e6) return alert('Use a file under 5 MB.'); t.a.value = ''; await t.go(); t.o.value = `data:${f.type || 'application/octet-stream'};base64,${b64e(await blobBytes(f))}`; } }); z.classList.add('slim'); body.append(z); }
  function urlTool(body) { const k = sel([['e', 'Encode'], ['d', 'Decode']], 'e'); textTool(body, { ph: 'Text or link part…', sample: 'coffee & cake = 100%', options: [field('Do', k)], fn: (t) => { try { return k.value === 'e' ? encodeURIComponent(t) : decodeURIComponent(t.replace(/\+/g, ' ')); } catch { throw new Error('This has a broken % code, or characters that cannot be converted.'); } } }); }
  function hashTool(body) {
    const w = panel(body), a = area('Type text, or pick a file below…', 'Text'), r = results(), cmp = txt('', 'Paste the expected code'), status = statusBox(); a.classList.add('half'); let got = [], turn = 0;
    const show = async (u) => { const me = ++turn, l = []; for (const k of ['SHA-256', 'SHA-1', 'SHA-512']) l.push([k, [...new Uint8Array(await crypto.subtle.digest(k, u))].map((b) => b.toString(16).padStart(2, '0')).join('')]); if (me !== turn) return; got = l; r.set(l); check1(); }, check1 = () => { const v = cmp.value.trim().toLowerCase(); if (!v) return status.clear(); const m = got.find((x) => x[1] === v); m ? status.set('ok', `It matches (${m[0]}).`) : status.set('err', 'It does not match.'); };
    const z = dropzone({ accept: '', label: 'Check a file', onFiles: async ([f]) => { a.value = ''; r.msg('Reading ' + f.name + '…'); show(await blobBytes(f)); } }); z.classList.add('slim'); r.classList.add('mono'); w.main.append(a, z, r); w.side.append(group(field('Compare with', cmp), hint('Use this to check that a download is exactly the file its maker published.')), status); cmp.addEventListener('input', check1); on([a], () => show(new TextEncoder().encode(a.value)));
  }
  function uuidTool(body) { const w = panel(body), c = num(5, 1, 1000), o = outArea('IDs'), go = () => { o.value = [...Array(Math.max(1, Math.min(1000, +c.value | 0)))].map(() => crypto.randomUUID()).join('\n'); }; w.main.append(o); w.side.append(group(field('How many', c)), actionBtn('Make new ones', 'arrow-clockwise', go), copyBtn(() => o.value)); on([c], go); }
  function regexTool(body) {
    const w = panel(body), p = txt('\\b\\w+@\\w+\\.\\w+\\b'), f = txt('gi'), a = area('Text to search…', 'Text', 'Write to asha@example.com or leo@example.org today.'), o = $('div', { class: 'card pad-l marked' }), r = results(), status = statusBox(); a.classList.add('half'); w.main.append(a, o); w.side.append(group(field('Pattern', p), field('Flags', f)), r, status); let wk = null, tm; const kill = () => { wk?.terminate(); wk = null; clearTimeout(tm); }; onLeave(kill);
    const src = URL.createObjectURL(new Blob(['onmessage=({data:[p,f,t]})=>{try{const r=new RegExp(p,f.includes("g")?f:f+"g"),m=[];for(const x of t.matchAll(r)){m.push([x.index,x[0].length]);if(m.length>=5000)break}postMessage({m:f.includes("g")?m:m.slice(0,1)})}catch(e){postMessage({e:e.message})}}'], { type: 'text/javascript' })); onLeave(() => URL.revokeObjectURL(src));
    on([p, f, a], debounce(() => { kill(); const t = a.value; wk = new Worker(src); tm = setTimeout(() => { kill(); r.set([]); o.textContent = t; status.set('err', 'This pattern takes too long. Make it simpler.'); }, 2000); wk.onmessage = ({ data }) => { kill(); if (data.e) { r.set([]); o.textContent = t; return status.set('err', data.e); } status.clear(); r.set([['Matches', data.m.length >= 5000 ? '5,000 or more (first 5,000 shown)' : data.m.length]]); let i = 0; const k = []; for (const [s, l] of data.m) { k.push(t.slice(i, s), $('mark', {}, t.slice(s, s + l))); i = s + l; } o.replaceChildren(...k, t.slice(i)); }; wk.postMessage([p.value, f.value, t]); }));
  }
  function jwtTool(body) { textTool(body, { ph: 'Paste a token (three parts split by dots)…', options: [hint('This shows what is inside. It does not check that the signature is real.')], fn: (t) => { const p = t.trim().replace(/^Bearer\s+/i, '').split('.'); if (p.length !== 3) throw new Error('A token has three parts split by dots.'); let h, b; try { [h, b] = p.slice(0, 2).map((x) => readJson(asText(b64d(x)))); if (!b || typeof b !== 'object') throw 0; } catch { throw new Error('This token could not be read.'); } const d = ['iat', 'nbf', 'exp'].filter((k) => Number.isFinite(b[k])).map((k) => `${{ iat: 'Issued', nbf: 'Valid from', exp: 'Expires' }[k]}: ${new Date(b[k] * 1000).toLocaleString()}${k === 'exp' && b[k] * 1000 < Date.now() ? ' (expired)' : ''}`); return `Header\n${JSON.stringify(h, null, 2)}\n\nContent\n${JSON.stringify(b, null, 2)}${d.length ? '\n\n' + d.join('\n') : ''}`; } }); }
  function timestampTool(body) { const i = txt(String(Math.floor(Date.now() / 1000))); calc(body, [field('Timestamp or date', i)], (r) => { const t = i.value.trim(), v = +t, d = t === '' ? new Date(NaN) : Number.isFinite(v) ? new Date(Math.abs(v) < 1e11 ? v * 1000 : Math.abs(v) < 1e14 ? v : Math.abs(v) < 1e17 ? v / 1e3 : v / 1e6) : new Date(t); if (Number.isNaN(+d)) return r.msg('Type a number like 1767225600, or a date like 2026-01-01 12:00.'); r.set([['Your time', d.toLocaleString()], ['UTC', d.toISOString()], ['Seconds', Math.floor(d / 1000)], ['Milliseconds', +d]]); }, 'Works both ways: numbers become dates, dates become numbers.'); }
  function colourTool(body) {
    const a = $('input', { type: 'color', value: '#0071e3' }), b = $('input', { type: 'color', value: '#ffffff' }), pv = $('div', { class: 'card pad-l sample' }, $('strong', {}, 'Large text sample'), $('p', {}, 'Small text sample. Can everyone read this?')); const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), lum = (h) => { const [r, g, c] = rgb(h).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * c; };
    const hsl = (h) => { const [r, g, c] = rgb(h).map((v) => v / 255), M = Math.max(r, g, c), m = Math.min(r, g, c), d = M - m, l = (M + m) / 2, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, H = !d ? 0 : M === r ? ((g - c) / d + 6) % 6 : M === g ? (c - r) / d + 2 : (r - g) / d + 4; return `hsl(${Math.round(H * 60)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`; };
    const w = calc(body, [field('Text colour', a), field('Background', b)], (r) => { pv.style.background = b.value; pv.style.color = a.value; const [x, y] = [lum(a.value), lum(b.value)].sort((p, q) => q - p), c = (x + 0.05) / (y + 0.05), f = Math.floor(c * 100) / 100; r.set([['Contrast', f + ' : 1'], ['Small text (needs 4.5)', c >= 4.5 ? 'Pass' : 'Fail'], ['Large text (needs 3)', c >= 3 ? 'Pass' : 'Fail'], ['Text colour', `${a.value}, rgb(${rgb(a.value).join(' ')}), ${hsl(a.value)}`], ['Background', `${b.value}, rgb(${rgb(b.value).join(' ')}), ${hsl(b.value)}`]]); }, 'Uses the WCAG AA rules for readable text.'); w.main.append(pv);
  }

  /* ================= calculators ================= */
  const UNITS = { Length: { Metre: 1, Kilometre: 1000, Centimetre: 0.01, Millimetre: 0.001, Mile: 1609.344, Yard: 0.9144, Foot: 0.3048, Inch: 0.0254, 'Nautical mile': 1852 }, Weight: { Kilogram: 1, Gram: 0.001, Milligram: 1e-6, Tonne: 1000, Pound: 0.45359237, Ounce: 0.028349523125, Stone: 6.35029318 }, Volume: { Litre: 1, Millilitre: 0.001, 'Cubic metre': 1000, 'US gallon': 3.785411784, 'UK gallon': 4.54609, 'US cup': 0.2365882365, 'US pint': 0.473176473, 'UK pint': 0.56826125, 'US tablespoon': 0.01478676478125, 'US teaspoon': 0.00492892159375 }, Area: { 'Square metre': 1, 'Square kilometre': 1e6, Hectare: 1e4, Acre: 4046.8564224, 'Square foot': 0.09290304, 'Square mile': 2589988.110336 }, Speed: { 'km/h': 1 / 3.6, 'm/s': 1, mph: 0.44704, Knot: 1852 / 3600 }, Data: { MB: 1e6, KB: 1e3, GB: 1e9, TB: 1e12, Byte: 1, Megabit: 125000, MiB: 1048576, GiB: 1073741824 }, Time: { Hour: 3600, Minute: 60, Second: 1, Day: 86400, Week: 604800 }, Energy: { Kilojoule: 1000, Kilocalorie: 4184, kWh: 3.6e6, Joule: 1 }, Temperature: { Celsius: 0, Fahrenheit: 0, Kelvin: 0 } };
  function unitTool(body) {
    const k = sel(Object.keys(UNITS).map((v) => [v, v]), 'Length'), v = num(1, null, null, 'any'), f = sel([]); const fill = () => f.replaceChildren(...Object.keys(UNITS[k.value]).map((u) => $('option', { value: u }, u))); fill(); k.addEventListener('change', fill);
    calc(body, [field('Measure', k), $('div', { class: 'two' }, field('Amount', v), field('From', f))], (r) => { const x = n(v); if (!need(x)) return r.msg('Type an amount.'); const U = UNITS[k.value]; if (k.value === 'Temperature') { const c = f.value === 'Celsius' ? x : f.value === 'Kelvin' ? x - 273.15 : (x - 32) / 1.8; if (c < -273.15 - 1e-9) return r.msg('Nothing can be colder than -273.15 °C.'); return r.set([['Celsius', nf(c) + ' °C'], ['Fahrenheit', nf(c * 1.8 + 32) + ' °F'], ['Kelvin', nf(c + 273.15) + ' K']]); } r.set(Object.keys(U).filter((u) => u !== f.value).map((u) => { const y = x * U[f.value] / U[u]; return [u, y && Math.abs(y) < 0.001 ? y.toPrecision(5) : y.toLocaleString('en-US', { maximumSignificantDigits: 9 })]; })); });
  }
  function percentTool(body) { const a = num(15, null, null, 'any'), b = num(200, null, null, 'any'); calc(body, [field('First number (A)', a), field('Second number (B)', b)], (r) => { const x = n(a), y = n(b); if (!need(x, y)) return r.msg('Type two numbers.'); r.set([[`${nf(x, 6)}% of ${nf(y, 6)}`, nf(x * y / 100, 4)], [`${nf(x, 6)} is what % of ${nf(y, 6)}`, y ? nf(x / y * 100, 4) + '%' : '-'], [`Change from ${nf(x, 6)} to ${nf(y, 6)}`, x ? (y >= x ? '+' : '') + nf((y - x) / Math.abs(x) * 100, 4) + '%' : '-'], [`${nf(y, 6)} plus ${nf(x, 6)}%`, nf(y * (1 + x / 100), 4)], [`${nf(y, 6)} minus ${nf(x, 6)}%`, nf(y * (1 - x / 100), 4)]]); }); }
  function loanTool(body) { const p = num(250000, 0, null, 'any'), i = num(6.5, 0, 100, 0.01), y = num(30, 0.1, 100, 'any'), x = num(0, 0, null, 'any'); calc(body, [field('Loan amount', p), $('div', { class: 'two' }, field('Yearly interest %', i), field('Years', y)), field('Extra each month', x)], (r) => {
    const P = n(p), R = n(i) / 1200, N = Math.round(n(y) * 12), E = n(x) || 0; if (!need(P, R, N) || P <= 0 || N < 1 || N > 1200 || R < 0 || E < 0) return r.msg('Type the amount, interest and years.'); const M = R ? P * R / (1 - (1 + R) ** -N) : P / N; const rows = [['Monthly payment', nf(M)], ['Total interest', nf(M * N - P)], ['Total paid', nf(M * N)]];
    if (E) { let b = P, m = 0, t = 0; while (b > 0.005 && m < 1200) { const q = b * R; t += q; b = b + q - Math.min(b + q, M + E); m++; } rows.push(['Paid off in', `${Math.floor(m / 12)} years ${m % 12} months`], ['Interest saved', nf(M * N - P - t)]); } r.set(rows);
  }, 'For a fixed rate. Fees, tax and insurance are not included.'); }
  function dateTool(body) {
    const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }, a = $('input', { type: 'date', value: '2000-01-01' }), b = $('input', { type: 'date', value: today() }), add = num(90, -100000, 100000);
    calc(body, [field('From (or birthday)', a), field('To', b), field('Days to add to "From"', add)], (r) => {
      if (!a.value || !b.value) return r.msg('Pick two dates.'); let s = new Date(a.value), e = new Date(b.value); const back = s > e; if (back) [s, e] = [e, s]; const days = Math.round((e - s) / 864e5); let m = (e.getUTCFullYear() - s.getUTCFullYear()) * 12 + e.getUTCMonth() - s.getUTCMonth(); const step = (q) => { const d = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + q, 1)); d.setUTCDate(Math.min(s.getUTCDate(), new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d; }; if (step(m) > e) m--; const rest = Math.round((e - step(m)) / 864e5); let work = 0; { const full = Math.floor(days / 7); work = full * 5; for (let i = full * 7; i < days; i++) { const g = (s.getUTCDay() + i) % 7; if (g && g < 6) work++; } }
      const z = new Date(+new Date(a.value) + (n(add) || 0) * 864e5); r.set([['Age or gap', `${Math.floor(m / 12)} years, ${m % 12} months, ${rest} days`], ['Total days', nf(days)], ['Weeks', `${nf(Math.floor(days / 7))} weeks, ${days % 7} days`], ['Weekdays (Mon to Fri, end day not counted)', nf(work)], ['"From" plus those days', Number.isNaN(+z) ? '-' : z.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })]]);
    });
  }
  function bmiTool(body) { const u = sel([['m', 'kg and cm'], ['i', 'Pounds and inches']], 'm'), a = num(70, 1, null, 'any'), h = num(175, 1, null, 'any'); u.addEventListener('change', () => { const k = u.value === 'i'; a.value = (k ? a.value * 2.20462 : a.value / 2.20462).toFixed(1); h.value = (k ? h.value / 2.54 : h.value * 2.54).toFixed(2); }); calc(body, [field('Units', u), $('div', { class: 'two' }, field('Weight', a), field('Height', h))], (r) => { const k = u.value === 'i', kg = n(a) * (k ? 0.45359237 : 1), m = n(h) * (k ? 0.0254 : 0.01); if (!need(kg, m) || kg <= 0 || m <= 0) return r.msg('Type your weight and height.'); const b = Math.round(kg / m / m * 10) / 10, w = (q) => nf(q * m * m / (k ? 0.45359237 : 1), 1); r.set([['BMI', nf(b, 1)], ['Adult range', b < 18.5 ? 'Below 18.5: underweight' : b < 25 ? '18.5 to 24.9: healthy' : b < 30 ? '25 to 29.9: overweight' : '30 or more: obese'], ['Healthy weight for this height', `${w(18.5)} to ${w(24.9)} ${k ? 'lb' : 'kg'}`]]); }, 'WHO ranges for adults. BMI does not see muscle, age or body type, so it is only a rough guide.'); }
  function tipTool(body) { const b = num(60, 0, null, 'any'), t = num(15, 0, 100, 'any'), p = num(2, 1, 1000); calc(body, [field('Bill', b), $('div', { class: 'two' }, field('Tip %', t), field('People', p))], (r) => { const x = n(b), q = n(t), k = Math.floor(n(p)); if (!need(x, q, k) || k < 1) return r.msg('Type the bill, tip and number of people.'); if (x < 0 || q < 0) return r.msg('The bill and tip cannot be negative.'); const T = Math.round(x * (100 + q) + 1e-6), lo = Math.floor(T / k), m = T % k; r.set([...(m ? [[`${m} ${m > 1 ? 'people pay' : 'person pays'}`, nf((lo + 1) / 100)], [`${k - m} ${k - m > 1 ? 'people pay' : 'person pays'}`, nf(lo / 100)]] : [['Each person pays', nf(lo / 100)]]), ['Tip', nf(T / 100 - x)], ['Total', nf(T / 100)]]); }); }
  function marginTool(body) { const c = num(40, 0, null, 'any'), p = num(100, 0, null, 'any'), d = num(0, 0, 100, 'any'), f = num(0, 0, 100, 'any'); calc(body, [$('div', { class: 'two' }, field('Your cost', c), field('Price', p)), $('div', { class: 'two' }, field('Discount %', d), field('Selling fee %', f))], (r) => { const C = n(c), P = n(p) * (1 - (n(d) || 0) / 100), F = P * (n(f) || 0) / 100; if (!need(C, P)) return r.msg('Type your cost and price.'); if (C < 0 || P < 0 || n(d) > 100) return r.msg('Use a discount from 0 to 100 and prices above 0.'); const g = P - F - C; r.set([['Profit for each sale', nf(g)], ['Margin (profit / price)', P ? nf(g / P * 100, 1) + '%' : '-'], ['Markup (profit / cost)', C ? nf(g / C * 100, 1) + '%' : '-'], ['Customer pays', nf(P)], ['Fee', nf(F)]]); }); }
  function timerTool(body) {
    const w = panel(body), kind = sel([['25', 'Focus, 25 minutes'], ['5', 'Short break, 5 minutes'], ['15', 'Long break, 15 minutes'], ['c', 'My own time'], ['s', 'Stopwatch']], '25'), own = num(10, 0.1, 1440, 'any'), of = field('Minutes', own), face = $('div', { class: 'clock huge', role: 'timer' }), status = statusBox(); let t0 = 0, kept = 0, id = null, ac = null; const title = document.title, up = () => kind.value === 's', len = () => up() ? 0 : (kind.value === 'c' ? Math.max(0.1, +own.value || 1) : +kind.value) * 6e4;
    const show = () => { const p = kept + (id ? Date.now() - t0 : 0), ms = up() ? p : Math.max(0, len() - p), s = up() ? Math.floor(ms / 1000) : Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); face.textContent = `${h ? h + ':' + String(m).padStart(2, '0') : m}:${String(s % 60).padStart(2, '0')}`; if (id) document.title = `${face.textContent} | Timer`; if (id && !up() && ms <= 0) { halt(); kept = 0; status.set('ok', 'Time is up.'); if (ac) for (let i = 0; i < 3; i++) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; g.gain.value = 0.2; o.connect(g).connect(ac.destination); o.start(ac.currentTime + i * 0.4); o.stop(ac.currentTime + i * 0.4 + 0.2); } } };
    const setBtn = (l, i) => btn.replaceChildren(icon(i, 20), l), halt = () => { if (id) { kept += Date.now() - t0; clearInterval(id); id = null; } document.title = title; setBtn('Start', 'play'); }; const btn = actionBtn('Start', 'play', () => { status.clear(); if (id) { halt(); return show(); } ac ||= new AudioContext(); ac.resume(); t0 = Date.now(); id = setInterval(show, 200); setBtn('Pause', 'pause'); show(); });
    const reset = () => { halt(); kept = 0; status.clear(); of.style.display = kind.value === 'c' ? '' : 'none'; show(); }; onLeave(() => { clearInterval(id); id = null; ac?.close(); }); w.main.append($('div', { class: 'card pad-l center' }, face)); w.side.append(group(field('Timer', kind), of, hint('Keep this tab open. It beeps when time is up.')), btn, $('button', { class: 'btn ghost wide', onclick: reset }, 'Reset'), status); on([kind, own], reset);
  }

  return [
    ['compress-image', 'image', 'arrows-in', 'Compress image', 'Make photos smaller for email, forms and websites.', compressImage, 'reduce size kb jpg png'],
    ['resize-image', 'image', 'resize', 'Resize image', 'Change the pixel size of one or many pictures.', resizeImage, 'scale dimensions'],
    ['crop-image', 'image', 'crop', 'Crop image', 'Cut to a square, story, wide or free shape.', cropImage, 'cut instagram'],
    ['convert-image', 'image', 'swap', 'Convert image', 'Change PNG, WebP, SVG and more to JPG, PNG or WebP.', convertImage, 'format avif bmp'],
    ['passport-photo', 'image', 'identification-card', 'Passport photo', 'Crop to the right size and print a full sheet.', passportPhoto, 'visa id photo'],
    ['hide-in-image', 'image', 'drop-half', 'Blur or hide parts', 'Cover faces, numbers and addresses in a picture.', hideInImage, 'redact censor pixelate'],
    ['watermark-image', 'image', 'drop', 'Watermark images', 'Put your name on one or many pictures.', watermarkImage, 'copyright logo'],
    ['rotate-image', 'image', 'flip-horizontal', 'Rotate or flip', 'Turn or mirror one or many pictures.', rotateImage, 'mirror'],
    ['join-images', 'image', 'columns', 'Join images', 'Put pictures together in a row, column or grid.', joinImages, 'collage merge combine stitch'],
    ['clean-photo', 'image', 'map-trifold', 'Remove photo location', 'Delete the hidden place, date and camera details.', cleanPhoto, 'exif gps metadata privacy'],
    ['colour-picker', 'image', 'palette', 'Pick colours', 'Get the colour codes from any picture.', pickColours, 'color hex eyedropper'],
    ['favicon', 'image', 'browser', 'Favicon maker', 'Turn a logo into every website icon you need.', favicon, 'ico icon logo'],
    ['screen-recorder', 'media', 'monitor', 'Screen recorder', 'Record your screen, with your voice if you like.', (b) => recorder(b, true), 'video capture'],
    ['voice-recorder', 'media', 'microphone', 'Voice recorder', 'Record a voice note and save it.', (b) => recorder(b, false), 'audio sound mic'],
    ['trim-audio', 'media', 'waveform', 'Trim audio', 'Cut out the part of a sound file you want.', (b) => trimAudio(b, false), 'cut mp3 wav ringtone'],
    ['video-to-audio', 'media', 'music-notes', 'Video to audio', 'Save only the sound from a video.', (b) => trimAudio(b, true), 'mp4 mp3 wav extract'],
    ['video-to-gif', 'media', 'gif', 'Video to GIF', 'Turn up to 15 seconds of video into a GIF.', videoToGif, 'mp4 animation'],
    ['word-counter', 'text', 'article', 'Word counter', 'Count words, characters and reading time.', wordCounter, 'letters characters'],
    ['change-case', 'text', 'text-aa', 'Change case', 'Switch between UPPER, lower, Title and more.', caseConvert, 'uppercase lowercase capital'],
    ['clean-lines', 'text', 'sort-ascending', 'Sort and clean lists', 'Remove repeats and empty lines, sort or shuffle.', cleanLines, 'duplicate alphabetical'],
    ['find-replace', 'text', 'magnifying-glass-plus', 'Find and replace', 'Swap a word everywhere in a long text.', findReplace, ''],
    ['compare-text', 'text', 'git-diff', 'Compare text', 'See what changed between two versions.', compareText, 'diff difference'],
    ['read-aloud', 'text', 'speaker-high', 'Read aloud', 'Listen to any text with your device\'s voices.', readAloud, 'text to speech tts voice'],
    ['markdown', 'text', 'markdown-logo', 'Markdown editor', 'Write Markdown, see it live, save it as HTML.', markdown, 'md html'],
    ['filler-text', 'text', 'paragraph', 'Filler text', 'Make lorem ipsum text for designs.', lorem, 'lorem ipsum placeholder'],
    ['invoice', 'business', 'receipt', 'Invoice maker', 'Make an invoice, quote or receipt as a PDF.', invoice, 'bill estimate freelance'],
    ['qr-code', 'business', 'qr-code', 'QR code maker', 'For links, Wi-Fi, email and phone. Never expires.', qrCode, 'qrcode wifi'],
    ['barcode', 'business', 'barcode', 'Barcode maker', 'Draw EAN, UPC, Code 128 and other barcodes.', barcode, 'ean upc label'],
    ['csv-json', 'business', 'table', 'CSV and JSON', 'Turn a spreadsheet file into JSON, or back.', csvJson, 'excel convert data'],
    ['make-zip', 'files', 'file-zip', 'Make a ZIP', 'Pack many files into one small file.', zipFiles, 'compress archive'],
    ['open-zip', 'files', 'folder-open', 'Open a ZIP', 'See and save the files inside a ZIP.', unzipFiles, 'extract unzip archive'],
    ['lock-file', 'files', 'shield', 'Lock any file', 'Protect any file with a password (AES-256).', lockFile, 'encrypt decrypt unlock'],
    ['password', 'files', 'password', 'Password maker', 'Make strong random passwords and PINs.', passwordGen, 'generator secure'],
    ['units', 'calc', 'ruler', 'Unit converter', 'Length, weight, volume, temperature and more.', unitTool, 'kg lb cm inch miles km celsius'],
    ['percentage', 'calc', 'percent', 'Percentage', 'Find a percent, a share or a change.', percentTool, 'percent increase'],
    ['loan', 'calc', 'bank', 'Loan calculator', 'See monthly payments and total interest.', loanTool, 'mortgage emi interest'],
    ['dates', 'calc', 'calendar', 'Age and dates', 'Work out an age, or the days between dates.', dateTool, 'birthday difference'],
    ['margin', 'calc', 'trend-up', 'Profit margin', 'Price a product with fees and discounts.', marginTool, 'markup discount sale'],
    ['tip', 'calc', 'users', 'Tip and split', 'Share a bill fairly between people.', tipTool, 'restaurant'],
    ['bmi', 'calc', 'scales', 'BMI calculator', 'Check your weight against your height.', bmiTool, 'health body mass'],
    ['timer', 'calc', 'timer', 'Timer', 'Focus timer, countdown and stopwatch.', timerTool, 'pomodoro stopwatch clock'],
    ['json', 'dev', 'brackets-curly', 'JSON formatter', 'Tidy, shrink and check JSON.', jsonTool, 'validate pretty minify'],
    ['base64', 'dev', 'code', 'Base64', 'Convert text both ways, and turn small files into data links.', base64, 'encode decode data uri'],
    ['url-encode', 'dev', 'link', 'URL encoder', 'Make text safe for links, or read it back.', urlTool, 'decode percent'],
    ['hash', 'dev', 'fingerprint', 'File checksum', 'Get SHA codes and check downloads.', hashTool, 'sha256 sha1 hash verify'],
    ['uuid', 'dev', 'hash', 'UUID maker', 'Make up to 1000 unique IDs at once.', uuidTool, 'guid'],
    ['regex', 'dev', 'asterisk', 'Regex tester', 'Try a search pattern and see the matches.', regexTool, 'regular expression'],
    ['jwt', 'dev', 'key', 'JWT reader', 'See what is inside a login token.', jwtTool, 'token decode'],
    ['timestamp', 'dev', 'clock', 'Timestamp', 'Turn Unix time into dates, and back.', timestampTool, 'unix epoch'],
    ['contrast', 'dev', 'swatches', 'Colour contrast', 'Check that text is easy to read, and get codes.', colourTool, 'wcag accessibility rgb hsl hex color'],
  ].map(([id, cat, ic, title, desc, fn, tags]) => ({ id, cat, ic, title, desc, run: fn, tags }));
}
