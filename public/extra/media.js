// Extra media tools: merge audio, audio speed and volume, video screenshot. Everything runs in the browser.
export default (h) => {
  const { $, icon, dropzone, statusBox, run, field, sel, num, actionBtn, group, workspace, fileList, download, fmtSize, baseName, canvasBlob, onLeave } = h;
  const RATE = 44100, MAX_MIN = 60;
  const ACCEPT = 'audio/*,video/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.oga,.flac,.webm,.mp4';
  const hint = (t) => $('p', { class: 'hint' }, t);
  const clock = (s) => { const t = Math.round(s * 10), m = Math.floor(t / 600); return `${m}:${((t - m * 600) / 10).toFixed(1).padStart(4, '0')}`; };

  /* ---------- sound helpers ---------- */
  // Decodes to the asked sample rate (the browser resamples), with at most 2 channels.
  async function decode(file, rate) {
    let buf;
    try { buf = await new OfflineAudioContext(2, 1, rate).decodeAudioData(await file.arrayBuffer()); }
    catch { throw new Error(`No sound could be read from "${file.name}". It may have no sound, be damaged, or be a type this browser cannot open.`); }
    if (!buf.length) throw new Error(`"${file.name}" has no sound in it.`);
    if (buf.numberOfChannels <= 2) return buf;
    const ctx = new OfflineAudioContext(2, buf.length, rate), src = ctx.createBufferSource(); // surround to stereo
    src.buffer = buf; src.connect(ctx.destination); src.start();
    return ctx.startRendering();
  }
  // Interleaved 16-bit samples. Returns how many had to be clipped.
  function toPcm(buf, channels, gain = 1) {
    const src = [...Array(channels)].map((_, c) => buf.getChannelData(Math.min(c, buf.numberOfChannels - 1)));
    const out = new Int16Array(buf.length * channels);
    let clipped = 0;
    for (let i = 0, o = 0; i < buf.length; i++) for (let c = 0; c < channels; c++) {
      let v = src[c][i] * gain;
      if (v > 1) { v = 1; clipped++; } else if (v < -1) { v = -1; clipped++; }
      out[o++] = Math.round(v * 32767);
    }
    return { out, clipped };
  }
  function wavBlob(parts, channels) {
    const size = parts.reduce((s, p) => s + p.byteLength, 0), d = new DataView(new ArrayBuffer(44));
    const str = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); d.setUint32(4, 36 + size, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, channels, true);
    d.setUint32(24, RATE, true); d.setUint32(28, RATE * channels * 2, true); d.setUint16(32, channels * 2, true); d.setUint16(34, 16, true); str(36, 'data'); d.setUint32(40, size, true);
    return new Blob([d.buffer, ...parts], { type: 'audio/wav' });
  }
  // A card that plays the finished sound; it replaces the old one each time.
  function resultCard(title) {
    const el = $('div');
    let url, player;
    const clear = () => { player?.pause(); if (url) URL.revokeObjectURL(url); url = player = null; el.replaceChildren(); };
    el.show = (blob) => { clear(); url = URL.createObjectURL(blob); player = $('audio', { controls: true, src: url, class: 'media', 'aria-label': title }); el.append($('div', { class: 'card pad-l' }, $('div', { class: 'card-h' }, $('strong', {}, title)), player)); };
    el.clear = clear; onLeave(clear);
    return el;
  }
  const errorBox = (m) => $('div', { class: 'status show err' }, icon('x', 18), $('span', {}, m));
  const fileBar = (ic, file, info, change) => $('div', { class: 'filebar' }, icon(ic, 22), $('div', { class: 'fn' }, $('strong', {}, file.name), info), $('button', { class: 'btn ghost sm', type: 'button', onclick: change }, 'Change file'));

  /* ---------- merge audio ---------- */
  function mergeAudio(body) {
    const files = [], status = statusBox(), result = resultCard('Joined sound'), holder = $('div', { style: 'display:none' }), count = $('strong');
    const gap = num(0, 0, 30, 0.5);
    let list;
    const refresh = () => {
      holder.style.display = files.length ? '' : 'none'; zone.style.display = files.length ? 'none' : '';
      count.textContent = `${files.length} file${files.length === 1 ? '' : 's'}`;
      status.clear(); result.clear();
      list?.querySelectorAll('.fi').forEach((e) => e.replaceChildren(icon('music-notes', 20)));
    };
    const addFiles = (fs) => { files.push(...fs.map((file) => ({ file }))); list.redraw(); };
    const zone = dropzone({ accept: ACCEPT, multiple: true, label: 'Select sound files', onFiles: addFiles });
    const add = dropzone({ accept: ACCEPT, multiple: true, label: 'Add more files', onFiles: addFiles }); add.classList.add('slim');
    list = fileList(files, refresh);
    const btn = actionBtn('Merge audio', 'waveform', () => run(btn, status, async (say) => {
      const todo = files.map((f) => f.file), g = gap.value.trim() === '' ? 0 : +gap.value;
      if (todo.length < 2) throw new Error('Add at least two sound files.');
      if (!(g >= 0 && g <= 30)) throw new Error('The silence between files must be from 0 to 30 seconds.');
      const parts = []; let frames = 0;
      for (const [i, f] of todo.entries()) {
        say(`Reading ${i + 1} of ${todo.length}: ${f.name}`);
        const buf = await decode(f, RATE);
        if (i && g) { const n = Math.round(g * RATE); parts.push(new Int16Array(n * 2)); frames += n; }
        frames += buf.length;
        if (frames > MAX_MIN * 60 * RATE) throw new Error(`The joined sound would be longer than ${MAX_MIN} minutes, which is too big for a browser. Use fewer or shorter files.`);
        parts.push(toPcm(buf, 2).out);
      }
      const blob = wavBlob(parts, 2);
      download(blob, 'merged.wav', 'audio/wav'); result.show(blob);
      return `Done: ${todo.length} files, ${clock(frames / RATE)} long, ${fmtSize(blob.size)} WAV.`;
    }));
    const w = workspace(holder);
    w.main.append($('div', { class: 'card' }, $('div', { class: 'card-h' }, count, $('span', { class: 'hint' }, 'Use the arrows to set the order')), list), add, result);
    w.side.append(group(field('Silence between files (seconds)', gap), hint(`Saved as a stereo WAV file: it opens everywhere but is bigger than MP3, about 10 MB a minute. Up to ${MAX_MIN} minutes in total.`)), btn, status);
    body.append(zone, holder);
  }

  /* ---------- speed and volume ---------- */
  function audioSpeed(body) {
    const holder = $('div');
    let token = 0;
    const zone = dropzone({ accept: ACCEPT, label: 'Select a sound file', onFiles: ([file]) => open(file) });
    onLeave(() => { token++; });
    async function open(file) {
      const mine = ++token;
      zone.style.display = 'none'; holder.replaceChildren($('p', { class: 'hint center' }, 'Reading the sound…'));
      let D;
      try { D = (await decode(file, RATE)).duration; }
      catch (e) { if (mine === token) { zone.style.display = ''; holder.replaceChildren(errorBox(e.message)); } return; }
      if (mine !== token) return;
      holder.replaceChildren();
      const speed = num(1.25, 0.5, 4, 0.05), vol = num(100, 0, 400, 5), len = hint(''), status = statusBox(), result = resultCard('Changed sound');
      const url = URL.createObjectURL(file), player = $('audio', { controls: true, src: url, class: 'media', 'aria-label': 'Original sound' });
      const free = () => { player.pause(); URL.revokeObjectURL(url); }; onLeave(free);
      const okSpeed = () => +speed.value >= 0.5 && +speed.value <= 4;
      const sync = () => { len.textContent = okSpeed() ? `Length: ${clock(D)} now, ${clock(D / +speed.value)} after.` : 'Speed must be from 0.5 to 4.'; };
      speed.addEventListener('input', sync); sync();
      const btn = actionBtn('Change and save', 'waveform', () => run(btn, status, async () => {
        const s = +speed.value, v = vol.value.trim() === '' ? NaN : +vol.value;
        if (!okSpeed()) throw new Error('Speed must be from 0.5 to 4.');
        if (!(v >= 0 && v <= 400)) throw new Error('Volume must be from 0 to 400 percent.');
        if (D / s > MAX_MIN * 60) throw new Error(`The result would be longer than ${MAX_MIN} minutes, which is too big for a browser.`);
        // Resampling to RATE / speed and playing at RATE changes the speed, and the browser filters out harsh aliasing.
        const buf = await decode(file, Math.round(RATE / s)), ch = buf.numberOfChannels, { out, clipped } = toPcm(buf, ch, v / 100);
        const blob = wavBlob([out], ch);
        download(blob, `${baseName(file.name)}-changed.wav`, 'audio/wav'); result.show(blob);
        const loud = clipped / out.length > 0.0005 ? ' Some loud parts were cut off and may sound rough. Try a lower volume.' : '';
        return `Done: ${clock(buf.length / RATE)} long, ${fmtSize(blob.size)} WAV.${loud}`;
      }));
      const w = workspace(holder);
      w.main.append(fileBar('music-notes', file, $('span', {}, `${clock(D)} · ${fmtSize(file.size)}`), () => { token++; free(); result.clear(); holder.replaceChildren(); zone.style.display = ''; zone.pick(); }),
        $('div', { class: 'card pad-l' }, $('div', { class: 'card-h' }, $('strong', {}, 'Original sound')), player), result);
      w.side.append(group($('div', { class: 'two' }, field('Speed (1 = normal)', speed), field('Volume (%)', vol)), len,
        hint('The pitch changes with the speed, like a tape: faster sounds higher, slower sounds deeper. At speed 1 the pitch stays the same.'), hint('Saved as WAV, which is bigger than MP3.')), btn, status);
    }
    body.append(zone, holder);
  }

  /* ---------- video screenshot ---------- */
  function videoScreenshot(body) {
    const holder = $('div');
    let close = () => {};
    onLeave(() => close());
    const zone = dropzone({ accept: 'video/*,.mp4,.webm,.mov,.m4v', label: 'Select a video', onFiles: ([file]) => open(file) });
    async function open(file) {
      const url = URL.createObjectURL(file), v = $('video', { controls: true, playsinline: true, preload: 'auto', class: 'media' });
      let gone = false;
      v.muted = true;
      close = () => { if (gone) return; gone = true; v.pause(); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); };
      const fail = (m) => { if (gone) return; close(); zone.style.display = ''; holder.replaceChildren(errorBox(m)); };
      const wait = (ev, ms) => new Promise((res) => { const done = () => { clearTimeout(k); v.removeEventListener(ev, done); res(); }, k = setTimeout(done, ms); v.addEventListener(ev, done); });
      zone.style.display = 'none'; holder.replaceChildren($('p', { class: 'hint center' }, 'Opening the video…'));
      const ready = await new Promise((res) => { v.addEventListener('loadeddata', () => res(true), { once: true }); v.addEventListener('error', () => res(false), { once: true }); setTimeout(() => res(v.readyState >= 1), 20000); v.src = url; v.load(); });
      if (gone) return;
      if (!ready) return fail('This browser cannot play that video. It may be damaged, or a type it does not know. MP4 and WebM work best.');
      if (!v.videoWidth) return fail('This file has no picture in it, only sound.');
      if (!Number.isFinite(v.duration)) { v.currentTime = 1e7; await wait('seeked', 5000); if (gone) return; v.currentTime = 0; await wait('seeked', 5000); if (gone) return; } // recordings without a stored length
      const D = Number.isFinite(v.duration) ? v.duration : 0;
      const slider = $('input', { type: 'range', min: 0, max: D, step: 0.01, value: 0 }), at = num(0, 0, D.toFixed(2), 0.01), type = sel([['png', 'PNG (exact)'], ['jpg', 'JPG (smaller)']], 'png'), status = statusBox();
      const go = (t) => { v.pause(); v.currentTime = Math.min(D, Math.max(0, t || 0)); };
      slider.addEventListener('input', () => go(+slider.value));
      at.addEventListener('change', () => go(+at.value));
      const show = () => { slider.value = v.currentTime; if (document.activeElement !== at || !v.paused) at.value = v.currentTime.toFixed(2); };
      v.addEventListener('timeupdate', show); v.addEventListener('seeked', () => { show(); if (v.paused) at.value = v.currentTime.toFixed(2); });
      const step = (label, d) => $('button', { class: 'btn ghost sm', type: 'button', onclick: () => go(v.currentTime + d) }, label);
      const btn = actionBtn('Save screenshot', 'camera', () => run(btn, status, async () => {
        v.pause();
        if (v.seeking) await wait('seeked', 8000);
        if (v.seeking || v.readyState < 2) throw new Error('The video is still loading this moment. Try again in a second.');
        const c = $('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext('2d').drawImage(v, 0, 0);
        const jpg = type.value === 'jpg', t = v.currentTime, blob = await canvasBlob(c, jpg ? 'image/jpeg' : 'image/png', 0.92);
        if (!blob) throw new Error('The picture could not be made. The video may be too large for this device.');
        const name = `${baseName(file.name)}-${t.toFixed(2).replace('.', '-')}s.${jpg ? 'jpg' : 'png'}`;
        download(blob, name, blob.type);
        return `Done: ${c.width} × ${c.height}, ${fmtSize(blob.size)}, from ${t.toFixed(2)} seconds.`;
      }));
      holder.replaceChildren();
      const w = workspace(holder);
      w.main.append(fileBar('monitor', file, $('span', {}, `${v.videoWidth} × ${v.videoHeight} · ${clock(D)}`), () => { close(); holder.replaceChildren(); zone.style.display = ''; zone.pick(); }),
        $('div', { class: 'card pad-l' }, v, $('div', { style: 'margin-top:14px' }, field('Drag to the moment you want', slider)), $('div', { class: 'row', style: 'margin-top:8px' }, step('− 1 s', -1), step('− 0.04 s', -0.04), step('+ 0.04 s', 0.04), step('+ 1 s', 1))));
      w.side.append(group(field('Moment (seconds)', at), field('Picture type', type), hint('Saved at the full size of the video. 0.04 seconds is about one frame in many videos.')), btn, status);
    }
    body.append(zone, holder);
  }

  return [
    { id: 'merge-audio', cat: 'media', ic: 'music-notes', title: 'Merge audio', desc: 'Join sound files into one, in the order you want.', run: mergeAudio, tags: 'join combine mp3 wav m4a songs voice notes' },
    { id: 'audio-speed', cat: 'media', ic: 'timer', title: 'Audio speed and volume', desc: 'Make a sound faster, slower, louder or quieter.', run: audioSpeed, tags: 'change tempo slow down speed up loud quiet mp3 wav' },
    { id: 'video-screenshot', cat: 'media', ic: 'camera', title: 'Video screenshot', desc: 'Save one moment of a video as a picture.', run: videoScreenshot, tags: 'frame grab still capture mp4 png jpg thumbnail' },
  ];
};
