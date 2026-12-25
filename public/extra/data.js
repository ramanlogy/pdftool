// Extra tools: CSV viewer, VAT/GST, compound interest, CSS gradient.
export default (h) => {
  const { $, icon, dropzone, statusBox, run, field, sel, num, check, actionBtn, group, workspace, download, fmtSize, baseName, onLeave, cheer } = h;

  const panel = (body) => { const d = $('div'); body.append(d); return workspace(d); };
  const hint = (t) => $('p', { class: 'hint' }, t);
  const results = () => {
    const el = $('div', { class: 'results', 'aria-live': 'polite' });
    el.set = (rows) => el.replaceChildren(...rows.map(([k, v], i) => $('div', { class: i ? 'res' : 'res main' }, $('span', {}, k), $('strong', {}, String(v)))));
    el.msg = (m) => el.replaceChildren(hint(m));
    return el;
  };
  const val = (i) => i.value.trim() === '' ? NaN : +i.value;
  const on = (els, fn) => { els.forEach((e) => e.addEventListener('input', fn)); fn(); };
  const copyBtn = (get, label = 'Copy') => {
    const t = $('span', {}, label);
    return $('button', { class: 'btn ghost wide', type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(get()); cheer('copy'); t.textContent = 'Copied'; } catch { t.textContent = 'Copy was blocked'; }
      setTimeout(() => { t.textContent = label; }, 1400);
    } }, icon('copy', 18), t);
  };
  /** Round half up to 2 decimals without binary slips (1.005 gives 1.01). */
  const r2 = (n) => Math.sign(n) * Math.round(Number((Math.abs(n) * 100).toPrecision(15))) / 100;
  const money = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* ================= CSV viewer ================= */
  const MAX_ROWS = 500, MAX_COLS = 60, MAX_CELL = 300;
  /** RFC 4180 fields: quotes, doubled quotes, separators and line breaks inside quotes. */
  function parse(t, sep, limit = Infinity) {
    const rows = [], N = t.length; let row = [], i = 0, open = false;
    const endRow = () => { if (row.length > 1 || row[0] !== '') rows.push(row); row = []; };
    while (i < N && rows.length < limit) {
      let cell = '';
      if (t[i] === '"') {
        i++; open = true;
        while (open) {
          const q = t.indexOf('"', i);
          if (q < 0) { cell += t.slice(i); i = N; break; }
          cell += t.slice(i, q);
          if (t[q + 1] === '"') { cell += '"'; i = q + 2; } else { i = q + 1; open = false; }
        }
      }
      const s = i;
      while (i < N && t[i] !== sep && t[i] !== '\n' && t[i] !== '\r') i++;
      row.push(cell + t.slice(s, i));
      if (i >= N) break;
      if (t[i] === sep) { i++; if (i >= N) row.push(''); continue; }
      i += t[i] === '\r' && t[i + 1] === '\n' ? 2 : 1;
      endRow();
    }
    if (row.length) endRow();
    return { rows, open };
  }
  /** The separator that gives the most rows with the same number of columns. */
  function guessSep(t, name) {
    let best = /\.tsv$/i.test(name) ? '\t' : ',', top = 0;
    for (const s of [',', '\t', ';', '|']) {
      const rows = parse(t.slice(0, 100000), s, 30).rows, n = rows[0]?.length || 0;
      if (n < 2) continue;
      const score = rows.filter((r) => r.length === n).length / rows.length + Math.min(n, 50) / 1000;
      if (score > top) { top = score; best = s; }
    }
    return best;
  }
  function decode(b) {
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
  }
  const PLAIN = /^[-+]?(\d+|\d{1,3}(,\d{3})+)?(\.\d+)?(e[-+]?\d+)?$/i;
  const toNum = (s) => { s = s.trim(); return /\d/.test(s) && PLAIN.test(s) ? +s.replace(/,/g, '') : NaN; };
  const words = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

  function csvViewer(body) {
    const holder = $('div');
    const zone = dropzone({ accept: '.csv,.tsv,.txt,text/csv,text/tab-separated-values', label: 'Select CSV file', onFiles: ([f]) => load(f) });
    body.append(zone, holder);
    async function load(file) {
      zone.style.display = 'none';
      holder.replaceChildren($('p', { class: 'hint center' }, `Opening ${file.name}…`));
      try {
        if (file.size > 150 * 1048576) throw new Error('This file is over 150 MB, which is too big to open as a table in a browser.');
        const text = decode(new Uint8Array(await file.arrayBuffer()));
        if (!text.trim()) throw new Error('This file is empty.');
        if (text.slice(0, 5000).includes('\0') || text.startsWith('PK\u0003\u0004')) throw new Error('This is not a text file. If it is an Excel file, save it as CSV first.');
        show(file, text);
      } catch (e) {
        const s = statusBox(); s.set('err', e.message); holder.replaceChildren(s); zone.style.display = '';
      }
    }
    function show(file, text) {
      holder.replaceChildren();
      const { main, side } = workspace(holder);
      const sep = sel([[',', 'Comma'], ['\t', 'Tab'], [';', 'Semicolon'], ['|', 'Vertical bar |']], guessSep(text, file.name));
      const head = check('First row is the header', true), safe = check('Make formulas safe in the export', true);
      const find = $('input', { type: 'text', placeholder: 'Type to filter rows', autocomplete: 'off' });
      const info = $('span', {}), note = hint(''), status = statusBox();
      const table = $('table', { style: 'border-collapse:collapse;font-size:14px;line-height:1.4;min-width:100%' });
      const wrap = $('div', { class: 'card', tabindex: '0', role: 'region', 'aria-label': 'Table', style: 'padding:0;overflow:auto;max-height:70vh' }, table);
      let header = [], rows = [], view = [], width = 0, col = -1, dir = 1, timer = 0, broken = false;
      const tell = () => broken ? status.set('err', 'A quote mark is opened but never closed in this file, so the last rows may be joined together.') : status.clear();

      const read = () => {
        const p = parse(text, sep.value);
        width = p.rows.reduce((m, r) => Math.max(m, r.length), 0);
        const first = head.input.checked ? p.rows[0] || [] : [];
        header = Array.from({ length: width }, (_, i) => first[i] || `Column ${i + 1}`);
        rows = head.input.checked ? p.rows.slice(1) : p.rows;
        col = -1; dir = 1;
        broken = p.open; tell();
        apply();
      };
      const apply = () => {
        const q = find.value.trim().toLowerCase();
        view = q ? rows.filter((r) => r.some((c) => c.toLowerCase().includes(q))) : rows.slice();
        if (col >= 0) {
          // numbers first, then text, blanks always last
          const keyed = view.map((r) => { const s = r[col] ?? '', n = toNum(s); return { r, s, n, k: !s.trim() ? 2 : Number.isNaN(n) ? 1 : 0 }; });
          keyed.sort((a, b) => a.k === 2 || b.k === 2 ? a.k - b.k : dir * (a.k - b.k || (a.k ? words.compare(a.s, b.s) : a.n - b.n)));
          view = keyed.map((x) => x.r);
        }
        draw();
      };
      const line = 'border-bottom:1px solid var(--line);';
      const draw = () => {
        const cols = Math.min(width, MAX_COLS);
        const ths = header.slice(0, cols).map((name, i) => $('th', { scope: 'col', 'aria-sort': i === col ? (dir > 0 ? 'ascending' : 'descending') : 'none', style: line + 'position:sticky;top:0;background:var(--surface2);padding:0;text-align:left' },
          $('button', { type: 'button', title: 'Sort by this column', style: 'font:inherit;font-weight:600;color:var(--ink);background:none;border:0;padding:11px 14px;cursor:pointer;white-space:nowrap;width:100%;text-align:left', onclick: () => {
            if (col !== i) { col = i; dir = 1; } else if (dir > 0) dir = -1; else { col = -1; dir = 1; }
            apply(); table.querySelectorAll('th button')[i]?.focus();
          } }, name.slice(0, 80), i === col ? (dir > 0 ? ' ▲' : ' ▼') : '')));
        const trs = view.slice(0, MAX_ROWS).map((r) => $('tr', {}, Array.from({ length: cols }, (_, i) => {
          const s = r[i] ?? '', n = !Number.isNaN(toNum(s));
          return $('td', { style: line + 'padding:9px 14px;white-space:pre-wrap;overflow-wrap:break-word;max-width:320px;vertical-align:top;' + (n ? 'text-align:right;font-variant-numeric:tabular-nums' : '') }, s.length > MAX_CELL ? s.slice(0, MAX_CELL) + '…' : s);
        })));
        table.replaceChildren($('thead', {}, $('tr', {}, ths)), $('tbody', {}, trs));
        const f = (n) => n.toLocaleString('en-US');
        info.textContent = `${f(rows.length)} row${rows.length === 1 ? '' : 's'} · ${f(width)} column${width === 1 ? '' : 's'} · ${fmtSize(file.size)}`;
        const parts = [];
        if (!view.length) parts.push(rows.length ? 'No rows match your search.' : 'There are no rows under the header.');
        else if (view.length > MAX_ROWS) parts.push(`Showing the first ${MAX_ROWS} of ${f(view.length)} rows${view.length < rows.length ? ' that match' : ''}. The export has all of them.`);
        else if (view.length < rows.length) parts.push(`${f(view.length)} of ${f(rows.length)} rows match.`);
        if (width > MAX_COLS) parts.push(`Showing the first ${MAX_COLS} of ${f(width)} columns.`);
        note.textContent = parts.join(' ');
        note.style.display = parts.length ? '' : 'none';
      };
      const cell = (s) => {
        // a spreadsheet runs cells that start like this as formulas; plain numbers such as -5 are left alone
        if (safe.input.checked && /^\s*[=+\-@]|^[\t\r\n]/.test(s) && Number.isNaN(toNum(s))) s = "'" + s;
        return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const btn = actionBtn('Export CSV', 'download-simple', () => run(btn, status, async () => {
        clearTimeout(timer); apply();
        if (!view.length) throw new Error('There are no rows to export. Clear the search first.');
        const list = head.input.checked ? [header, ...view] : view;
        const out = list.map((r) => { const s = Array.from({ length: width }, (_, i) => cell(r[i] ?? '')).join(','); return s || '""'; }).join('\r\n') + '\r\n';
        download(new Blob(['\ufeff' + out], { type: 'text/csv;charset=utf-8' }), `${baseName(file.name)}-export.csv`);
        return `Done: ${view.length.toLocaleString('en-US')} row${view.length === 1 ? '' : 's'} exported.`;
      }));
      find.addEventListener('input', () => { tell(); clearTimeout(timer); timer = setTimeout(apply, 200); });
      onLeave?.(() => clearTimeout(timer));
      sep.addEventListener('change', read); head.input.addEventListener('change', read);
      main.append($('div', { class: 'filebar' }, icon('table', 22), $('div', { class: 'fn' }, $('strong', {}, file.name), info),
        $('button', { class: 'btn ghost sm', type: 'button', onclick: () => { holder.replaceChildren(); zone.style.display = ''; zone.pick(); } }, 'Change file')), note, wrap);
      side.append(group(field('Search', find), field('Columns split by', sep), head, safe,
        hint('Click a column name to sort. The export keeps your search and sort order. Safe formulas means a cell that starts with =, +, - or @ gets a \' in front, so a spreadsheet shows it as text.')), btn, status);
      read();
    }
  }

  /* ================= VAT / GST ================= */
  function taxVat(body) {
    const { main, side } = panel(body), r = results();
    const amt = num(1000, 0, 1e12, 'any'), rate = num(20, 0, 100, 'any'), mode = sel([['add', 'Add tax to the price'], ['remove', 'Take tax out of the price']], 'add');
    main.append(r);
    side.append(group(field('What to do', mode), field('Amount', amt), field('Tax rate (%)', rate),
      hint('Every country has its own rate, so type the one you need. Amounts are rounded to 2 decimals. This is a calculator, not tax advice.')));
    on([mode, amt, rate], () => {
      const a = val(amt), p = val(rate);
      if (!Number.isFinite(a) || !Number.isFinite(p)) return r.msg('Type an amount and a tax rate.');
      if (a < 0 || a > 1e12) return r.msg('The amount must be from 0 to 1,000,000,000,000.');
      if (p < 0 || p > 100) return r.msg('The tax rate must be from 0 to 100.');
      const add = mode.value === 'add', given = r2(a);
      const net = add ? given : r2(given * 100 / (100 + p)), tax = add ? r2(given * p / 100) : r2(given - net), gross = add ? r2(net + tax) : given;
      const rows = [['Price before tax', money(net)], [`Tax (${p}%)`, money(tax)], ['Price with tax', money(gross)]];
      r.set(add ? rows.reverse() : rows);
    });
  }

  /* ================= compound interest ================= */
  const svg = (tag, attrs, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
  function compound(body) {
    const { main, side } = panel(body), r = results(), more = $('div', { style: 'display:grid;gap:14px' });
    const start = num(10000, 0, 1e12, 'any'), dep = num(500, 0, 1e9, 'any'), rate = num(8, 0, 100, 'any'), years = num(10, 1, 60, 1);
    const every = sel([[12, 'Every month'], [4, 'Every 3 months'], [1, 'Every year']], 12), comp = sel([[365, 'Daily'], [12, 'Monthly'], [4, 'Every 3 months'], [2, 'Every 6 months'], [1, 'Yearly']], 12), when = sel([['end', 'At the end of each period'], ['start', 'At the start of each period']], 'end');
    main.append(r, more);
    side.append(group(field('Starting amount', start), field('Regular deposit', dep), field('Deposit how often', every), field('Deposit made', when), field('Interest per year (%)', rate), field('Interest added', comp), field('Years', years),
      hint('Assumes the rate never changes and there is no tax or fee. Deposits made between two interest dates earn a fair share for that time. Real returns can be lower.')));
    on([start, dep, every, when, rate, comp, years], () => {
      more.replaceChildren();
      const P = val(start), D = val(dep), R = val(rate), Y = val(years), f = +every.value, n = +comp.value;
      if (![P, D, R, Y].every(Number.isFinite)) return r.msg('Fill in every box. Use 0 if you make no deposits.');
      if (P < 0 || D < 0 || P > 1e12 || D > 1e9) return r.msg('Amounts must be 0 or more, up to 1,000,000,000,000 to start and 1,000,000,000 per deposit.');
      if (R < 0 || R > 100) return r.msg('The interest rate must be from 0 to 100.');
      if (!Number.isInteger(Y) || Y < 1 || Y > 60) return r.msg('Years must be a whole number from 1 to 60.');
      const g = Math.pow(1 + R / 100 / n, n / f), rows = [];
      let bal = P, paid = P;
      for (let y = 1; y <= Y; y++) {
        for (let k = 0; k < f; k++) { bal = when.value === 'start' ? (bal + D) * g : bal * g + D; paid += D; }
        rows.push({ y, paid, bal, int: Math.max(0, bal - paid) });
      }
      const last = rows[Y - 1];
      r.set([[`Balance after ${Y} year${Y > 1 ? 's' : ''}`, money(last.bal)], ['You paid in', money(last.paid)], ['Interest earned', money(last.int)]]);
      if (!last.bal) return;
      const W = 600, H = 220, step = W / Y, bw = Math.max(2, step * 0.72), c1 = 'var(--mut)', c2 = 'var(--acc)';
      const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', style: 'width:100%;height:220px;display:block;border-bottom:1px solid var(--line)', 'aria-label': `Bar chart. The balance grows from ${money(rows[0].bal)} after year 1 to ${money(last.bal)} after year ${Y}. All values are in the table below.` });
      for (const q of rows) {
        const x = (q.y - 1) * step + (step - bw) / 2, a = q.paid / last.bal * H, b = q.int / last.bal * H, t = svg('title', {}, `Year ${q.y}: ${money(q.bal)}`);
        chart.append(svg('g', {}, t, svg('rect', { x, y: H - a, width: bw, height: a, style: `fill:${c1}` }), svg('rect', { x, y: H - a - b, width: bw, height: b, style: `fill:${c2}` })));
      }
      const key = (c, t) => $('span', { style: 'display:inline-flex;align-items:center;gap:7px' }, $('span', { style: `width:12px;height:12px;border-radius:4px;background:${c}` }), t);
      more.append($('div', { class: 'card pad-l' },
        $('div', { class: 'row', style: 'font-size:14px;margin-bottom:14px;gap:6px 18px' }, key(c1, 'Paid in'), key(c2, 'Interest'), $('span', { style: 'margin-left:auto;color:var(--mut)' }, `Top of chart: ${money(last.bal)}`)),
        chart, $('div', { style: 'display:flex;justify-content:space-between;font-size:13px;color:var(--mut);margin-top:6px' }, $('span', {}, 'Year 1'), Y > 1 ? $('span', {}, `Year ${Y}`) : null)));
      const c = (tag, t, i) => $(tag, { scope: tag === 'th' ? 'col' : null, style: `padding:9px 12px;border-bottom:1px solid var(--line);white-space:nowrap;text-align:${i ? 'right' : 'left'}` }, t);
      more.append($('div', { class: 'card', tabindex: '0', role: 'region', 'aria-label': 'Year by year', style: 'padding:0;overflow:auto;max-height:420px' }, $('table', { style: 'border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums' },
        $('thead', {}, $('tr', {}, ['Year', 'Paid in', 'Interest', 'Balance'].map((t, i) => c('th', t, i)))),
        $('tbody', {}, rows.map((q) => $('tr', {}, [String(q.y), money(q.paid), money(q.int), money(q.bal)].map((t, i) => c('td', t, i))))))));
    });
  }

  /* ================= CSS gradient ================= */
  function gradient(body) {
    const { main, side } = panel(body);
    const kind = sel([['linear', 'Linear (straight)'], ['circle', 'Radial (circle)'], ['ellipse', 'Radial (oval)']], 'linear'), angle = num(135, 0, 360, 1), af = field('Angle (degrees)', angle);
    const box = $('div', { role: 'img', 'aria-label': 'Gradient preview', style: 'height:300px;border-radius:var(--r);box-shadow:var(--shadow)' });
    const code = $('div', { class: 'card pad-l', style: 'font:500 14px/1.6 ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere' }), list = $('div', { style: 'display:grid;gap:12px' }), msg = hint('');
    let stops = [{ c: '#0071e3', p: 0 }, { c: '#34c759', p: 100 }], css = '';
    const draw = () => {
      const lin = kind.value === 'linear', a = val(angle); af.style.display = lin ? '' : 'none';
      const bad = stops.some((s) => !(s.p >= 0 && s.p <= 100)) ? 'Each position must be from 0 to 100.' : lin && !(a >= 0 && a <= 360) ? 'The angle must be from 0 to 360.' : '';
      msg.textContent = bad || 'An angle of 0 goes up, 90 goes to the right. Colours are placed in order of position.';
      if (bad) return;
      const parts = stops.slice().sort((x, y) => x.p - y.p).map((s) => `${s.c} ${s.p}%`).join(', ');
      css = `background: ${lin ? `linear-gradient(${a}deg, ` : `radial-gradient(${kind.value} at center, `}${parts});`;
      box.style.background = css.slice(12, -1); code.textContent = css;
    };
    const add = $('button', { class: 'btn ghost wide', type: 'button', onclick: () => {
      const s = stops.slice().sort((x, y) => x.p - y.p); let k = 1;
      for (let i = 1; i < s.length; i++) if (s[i].p - s[i - 1].p > s[k].p - s[k - 1].p) k = i;
      const mid = '#' + [1, 3, 5].map((i) => Math.round((parseInt(s[k].c.slice(i, i + 2), 16) + parseInt(s[k - 1].c.slice(i, i + 2), 16)) / 2).toString(16).padStart(2, '0')).join('');
      stops = [...s.slice(0, k), { c: mid, p: Math.round((s[k].p + s[k - 1].p) / 2) || 0 }, ...s.slice(k)]; build();
    } }, icon('plus', 18), 'Add colour');
    const build = () => {
      list.replaceChildren(...stops.map((s, i) => {
        const c = $('input', { type: 'color', value: s.c }), p = num(s.p, 0, 100, 1);
        c.addEventListener('input', () => { s.c = c.value; draw(); }); p.addEventListener('input', () => { s.p = val(p); draw(); });
        return $('div', { style: 'display:grid;grid-template-columns:1fr 1fr auto;gap:10px;align-items:end' }, field(`Colour ${i + 1}`, c), field(`Position ${i + 1} (%)`, p),
          $('button', { class: 'ib', type: 'button', title: 'Remove', 'aria-label': `Remove colour ${i + 1}`, style: 'height:44px', disabled: stops.length < 3, onclick: () => { stops.splice(i, 1); build(); } }, icon('x', 16)));
      }));
      add.disabled = stops.length >= 8; draw();
    };
    main.append(box, code); side.append(group(field('Type', kind), af, list, add, msg), copyBtn(() => css, 'Copy CSS'));
    kind.addEventListener('input', draw); angle.addEventListener('input', draw); build();
  }

  return [
    { id: 'csv-viewer', cat: 'business', ic: 'table', title: 'CSV viewer', desc: 'Open a CSV file as a table, then sort, search and export it.', run: csvViewer, tags: 'spreadsheet excel tsv table open filter sort' },
    { id: 'tax-vat', cat: 'calc', ic: 'receipt', title: 'VAT and GST', desc: 'Add tax to a price, or take it out.', run: taxVat, tags: 'tax vat gst sales tax' },
    { id: 'compound-interest', cat: 'calc', ic: 'trend-up', title: 'Compound interest', desc: 'See how savings grow with interest and regular deposits.', run: compound, tags: 'savings investment sip deposit growth bank' },
    { id: 'css-gradient', cat: 'dev', ic: 'palette', title: 'CSS gradient', desc: 'Mix colours into a gradient and copy the CSS.', run: gradient, tags: 'background linear radial color design' },
  ];
};
