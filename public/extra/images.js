// Extra picture tools: animated GIF from photos, and cutting a picture into a grid.
import { GIFEncoder, quantize, applyPalette } from '../vendor/gifenc.mjs';

export default (h) => {
  const { $, icon, dropzone, statusBox, run, field, sel, num, actionBtn, group, workspace, download, downloadMany, fmtSize, baseName, canvasBlob, blobBytes, fileList, onLeave } = h;
  const IMG = 'image/*';
  const hint = (t) => $('p', { class: 'hint' }, t);
  const tick = () => new Promise((r) => setTimeout(r));

  async function loadBitmap(file) {
    const url = URL.createObjectURL(file);
    try {
      try { return await createImageBitmap(file); }
      catch { const i = new Image(); i.src = url; await i.decode(); return await createImageBitmap(i); }
    } catch { throw new Error(`"${file.name}" could not be opened. It is damaged or this browser cannot read that picture type.`); }
    finally { URL.revokeObjectURL(url); }
  }
  function whole(input, min, max, name) {
    const v = input.value.trim() === '' ? NaN : +input.value;
    if (!Number.isInteger(v) || v < min || v > max) throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
    return v;
  }

  /* ================= photos to GIF ================= */
  function imagesToGif(body) {
    const files = [], status = statusBox();
    let gone = false, resultUrl = null;
    const secs = num(0.5, 0.05, 10, 0.05);
    const size = sel([[320, 'Small (320 px)'], [480, 'Medium (480 px)'], [720, 'Large (720 px)'], [1080, 'Very large (1080 px)']], 480);
    const shape = sel([['first', 'Same as first photo'], ['1', 'Square (1:1)'], ['0.8', 'Portrait (4:5)'], ['0.5625', 'Tall (9:16)'], ['1.7777777778', 'Wide (16:9)']], 'first');
    const fit = sel([['contain', 'Show the whole photo'], ['cover', 'Fill the frame (cuts edges)']], 'contain');
    const bg = $('input', { type: 'color', value: '#ffffff' });
    const loop = sel([['0', 'Forever'], ['-1', 'Once'], ['2', '3 times']], '0');
    const result = $('div', { class: 'card', style: 'display:none;padding:16px' });
    const clearResult = () => { if (resultUrl) URL.revokeObjectURL(resultUrl); resultUrl = null; result.replaceChildren(); result.style.display = 'none'; };
    onLeave(() => { gone = true; clearResult(); files.forEach((f) => URL.revokeObjectURL(f.url)); });

    const ws = $('div', { style: 'display:none' });
    const add = (fs) => { files.push(...fs.map((file) => ({ file, url: URL.createObjectURL(file) }))); list.redraw(); };
    const zone = dropzone({ accept: IMG, multiple: true, label: 'Select photos', onFiles: add });
    const more = dropzone({ accept: IMG, multiple: true, label: 'Add more photos', onFiles: add }); more.classList.add('slim');
    const list = fileList(files, () => { ws.style.display = files.length ? '' : 'none'; zone.style.display = files.length ? 'none' : ''; }, true);
    const w = workspace(ws);

    const btn = actionBtn('Make GIF', 'gif', () => run(btn, status, async (say) => {
      const todo = files.map((f) => f.file); // the list can change while we work
      if (todo.length < 2) throw new Error('Add at least two photos.');
      if (todo.length > 200) throw new Error('Use 200 photos or fewer in one GIF.');
      const s = secs.value.trim() === '' ? NaN : +secs.value;
      if (!(s >= 0.05 && s <= 10)) throw new Error('Seconds per photo must be from 0.05 to 10.');
      const opt = { fit: fit.value, bg: bg.value, repeat: +loop.value };
      const max = +size.value, ratioChoice = shape.value;
      clearResult();
      const gif = GIFEncoder(), c = $('canvas');
      let ctx;
      for (const [i, file] of todo.entries()) {
        say(`Photo ${i + 1} of ${todo.length}…`);
        await tick();
        const bmp = await loadBitmap(file);
        if (gone) { bmp.close(); throw new Error('Stopped.'); }
        if (!i) {
          const r = ratioChoice === 'first' ? bmp.width / bmp.height : +ratioChoice;
          c.width = Math.max(1, Math.round(r >= 1 ? max : max * r));
          c.height = Math.max(1, Math.round(r >= 1 ? max / r : max));
          ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.imageSmoothingQuality = 'high';
        }
        ctx.fillStyle = opt.bg; ctx.fillRect(0, 0, c.width, c.height);
        const k = Math[opt.fit === 'cover' ? 'max' : 'min'](c.width / bmp.width, c.height / bmp.height);
        const dw = bmp.width * k, dh = bmp.height * k;
        ctx.drawImage(bmp, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh); bmp.close();
        const { data } = ctx.getImageData(0, 0, c.width, c.height);
        const palette = quantize(data, 256);
        gif.writeFrame(applyPalette(data, palette), c.width, c.height, { palette, delay: Math.round(s * 100) * 10, repeat: opt.repeat });
      }
      gif.finish();
      const blob = new Blob([gif.bytes()], { type: 'image/gif' });
      resultUrl = URL.createObjectURL(blob);
      result.replaceChildren($('img', { src: resultUrl, alt: 'Your finished GIF', style: 'display:block;max-width:100%;max-height:70vh;margin:0 auto;border-radius:8px' }));
      result.style.display = '';
      download(blob, 'photos.gif', 'image/gif');
      return `Done: ${todo.length} photos, ${c.width} x ${c.height} px, ${fmtSize(blob.size)}.`;
    }));
    w.main.append(result, $('div', { class: 'card' }, list), more);
    w.side.append(group(field('Seconds per photo', secs), field('Longest side', size), field('Shape', shape), field('Photos of another shape', fit),
      $('div', { class: 'two' }, field('Background', bg), field('Play', loop)),
      hint('Photos play from top to bottom of the list. GIF allows 256 colours per photo, so colours can look a little rough. Smaller sizes make much smaller files.')), btn, status);
    body.append(zone, ws);
  }

  /* ================= split picture ================= */
  function splitImage(body) {
    const holder = $('div');
    let bmp = null, turn = 0;
    const drop = () => { turn++; bmp?.close(); bmp = null; };
    onLeave(drop);
    const zone = dropzone({ accept: IMG, label: 'Select a picture', onFiles: ([f]) => open(f) });
    body.append(zone, holder);

    async function open(file) {
      drop(); const mine = turn;
      zone.style.display = 'none';
      holder.replaceChildren($('p', { class: 'hint center' }, `Opening ${file.name}…`));
      let b;
      try { b = await loadBitmap(file); }
      catch (e) {
        if (mine !== turn) return;
        zone.style.display = '';
        holder.replaceChildren($('div', { class: 'status show err' }, icon('x', 18), $('span', {}, e.message)));
        return;
      }
      if (mine !== turn) return b.close();
      bmp = b;
      build(file);
    }

    function build(file) {
      holder.replaceChildren();
      const w = workspace(holder), status = statusBox(), pic = bmp;
      const grid = sel([['3x1', '3 across, 1 down'], ['3x2', '3 across, 2 down'], ['3x3', '3 across, 3 down'], ['2x1', '2 across, 1 down'], ['1x2', '1 across, 2 down'], ['2x2', '2 across, 2 down'], ['custom', 'My own numbers']], '3x3');
      const cols = num(3, 1, 20), rows = num(3, 1, 20);
      const own = $('div', { class: 'two', style: 'display:none' }, field('Across', cols), field('Down', rows));
      const shape = sel([['0', 'Use the whole picture'], ['1', 'Square (1:1)'], ['0.8', 'Portrait (4:5)'], ['0.75', 'Portrait (3:4)']], '1');
      const fmt = sel([['jpg', 'JPG'], ['png', 'PNG']], file.type === 'image/jpeg' ? 'jpg' : 'png');
      const view = $('canvas', { role: 'img', 'aria-label': 'Picture with the cut lines', style: 'display:block;max-width:100%;height:auto;margin:0 auto;border-radius:6px' });
      const info = hint('');

      /** Cut lines in source pixels. Fixed shapes take the largest centred area. */
      const plan = () => {
        const C = whole(cols, 1, 20, 'Across'), R = whole(rows, 1, 20, 'Down'), r = +shape.value;
        let xs, ys;
        if (r) {
          // every piece gets exactly the same pixel size
          const tw = Math.floor(Math.min(pic.width / C, (pic.height / R) * r)), th = Math.min(Math.round(tw / r), Math.floor(pic.height / R));
          const x0 = Math.floor((pic.width - tw * C) / 2), y0 = Math.floor((pic.height - th * R) / 2);
          xs = Array.from({ length: C + 1 }, (_, i) => x0 + i * tw); ys = Array.from({ length: R + 1 }, (_, i) => y0 + i * th);
        } else {
          xs = Array.from({ length: C + 1 }, (_, i) => Math.round(i * pic.width / C)); ys = Array.from({ length: R + 1 }, (_, i) => Math.round(i * pic.height / R));
        }
        if (xs[1] - xs[0] < 1 || ys[1] - ys[0] < 1) throw new Error('The picture is too small for that many pieces.');
        return { C, R, xs, ys };
      };
      const draw = () => {
        const k = Math.min(1, 900 / Math.max(pic.width, pic.height));
        view.width = Math.max(1, Math.round(pic.width * k)); view.height = Math.max(1, Math.round(pic.height * k));
        const x = view.getContext('2d');
        x.drawImage(pic, 0, 0, view.width, view.height);
        let p;
        try { p = plan(); } catch (e) { info.textContent = e.message; return; }
        const X = p.xs.map((v) => v * k), Y = p.ys.map((v) => v * k), L = X[0], T = Y[0], W = X[p.C] - L, H = Y[p.R] - T;
        x.fillStyle = 'rgba(0,0,0,.6)'; x.beginPath(); x.rect(0, 0, view.width, view.height); x.rect(L, T, W, H); x.fill('evenodd');
        for (const [color, lw] of [['rgba(0,0,0,.55)', 5], ['#fff', 2]]) {
          x.strokeStyle = color; x.lineWidth = lw; x.beginPath();
          X.forEach((v) => { x.moveTo(v, T); x.lineTo(v, T + H); }); Y.forEach((v) => { x.moveTo(L, v); x.lineTo(L + W, v); });
          x.stroke();
        }
        const n = p.C * p.R;
        info.textContent = `${n} piece${n > 1 ? 's' : ''}, about ${p.xs[1] - p.xs[0]} x ${p.ys[1] - p.ys[0]} px each.${+shape.value ? ' The dark area is cut off.' : ''}`;
      };
      const sync = () => {
        if (grid.value === 'custom') own.style.display = '';
        else { own.style.display = 'none'; [cols.value, rows.value] = grid.value.split('x'); }
        draw();
      };
      grid.addEventListener('change', sync);
      for (const e of [cols, rows]) e.addEventListener('input', draw);
      shape.addEventListener('change', draw);

      const btn = actionBtn('Split picture', 'grid-four', () => run(btn, status, async (say) => {
        const { C, R, xs, ys } = plan(), ext = fmt.value, outs = [], total = C * R, c = $('canvas');
        for (let r = 0; r < R; r++) for (let q = 0; q < C; q++) {
          const i = r * C + q + 1;
          say(`Piece ${i} of ${total}…`);
          c.width = xs[q + 1] - xs[q]; c.height = ys[r + 1] - ys[r];
          const x = c.getContext('2d');
          if (ext === 'jpg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
          x.drawImage(pic, xs[q], ys[r], c.width, c.height, 0, 0, c.width, c.height);
          const b = await canvasBlob(c, ext === 'jpg' ? 'image/jpeg' : 'image/png', 0.93);
          if (!b) throw new Error('This picture is too large for the browser. Make it smaller first.');
          outs.push({ name: `${baseName(file.name)}-${String(i).padStart(String(total).length, '0')}.${ext}`, bytes: await blobBytes(b) });
        }
        downloadMany(outs, `${baseName(file.name)}-pieces.zip`);
        return `Done: ${total} piece${total > 1 ? 's in one .zip' : ''}.`;
      }));

      w.main.append($('div', { class: 'filebar' }, icon('image', 22),
        $('div', { class: 'fn' }, $('strong', {}, file.name), $('span', {}, `${pic.width} x ${pic.height} px · ${fmtSize(file.size)}`)),
        $('button', { class: 'btn ghost sm', type: 'button', onclick: () => { drop(); holder.replaceChildren(); zone.style.display = ''; zone.pick(); } }, 'Change picture')),
      $('div', { class: 'card', style: 'padding:16px' }, view, info));
      w.side.append(group(field('Grid', grid), own, field('Shape of each piece', shape), field('Save as', fmt),
        hint('Pieces are numbered left to right, top to bottom. For an Instagram profile grid, post the highest number first and number 1 last.')), btn, status);
      sync();
    }
  }

  return [
    { id: 'images-to-gif', cat: 'image', ic: 'gif', title: 'Photos to GIF', desc: 'Turn a set of photos into one moving GIF.', tags: 'animated gif maker animation slideshow jpg png pictures images', run: imagesToGif },
    { id: 'split-image', cat: 'image', ic: 'grid-four', title: 'Split picture', desc: 'Cut a picture into a grid, such as 3 by 3 for Instagram.', tags: 'split image grid instagram tiles slice cut carousel 3x3 3x1 photo', run: splitImage },
  ];
};
