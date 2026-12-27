// Просмотр PDF поверх страницы. Дерево под ним остаётся как было.
// Лист рисуется целиком в размер экрана, а при увеличении поверх рисуется чёткий видимый участок:
// целый лист А1 в большом масштабе не помещается в память телефона.
const VENDOR = new URL('../vendor/pdfjs/', import.meta.url).href;
const MAX_ZOOM = 12;
const MAX_PIXELS = 8e6;

let library;
function loadLibrary() {
  library ??= import(VENDOR + 'pdf.min.mjs').then(lib => {
    lib.GlobalWorkerOptions.workerSrc = VENDOR + 'pdf.worker.min.mjs';
    return lib;
  }).catch(() => { library = null; throw new Error('Не загрузился модуль просмотра PDF. Проверьте связь.'); });
  return library;
}

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

/**
 * Открывает просмотр. read() возвращает содержимое файла, close вызывается кнопкой «Назад»,
 * failed(error) возвращает узел с сообщением. Результат — функция, которая убирает просмотр.
 */
export function openViewer({ name, read, close, failed }) {
  const counter = el('span', { className: 'pages' });
  const sheets = el('div', { className: 'sheets' }, el('p', { className: 'center', textContent: 'Открываю PDF…' }));
  const box = el('div', { className: 'scroll', tabIndex: 0 }, sheets);
  const back = el('button', { className: 'back', textContent: '‹', ariaLabel: 'Назад к структуре', onclick: close });
  const minus = el('button', { textContent: '−', ariaLabel: 'Уменьшить', onclick: () => step(1 / 1.5) });
  const plus = el('button', { textContent: '+', ariaLabel: 'Увеличить', onclick: () => step(1.5) });
  const view = el('div', { className: 'viewer', role: 'dialog', ariaLabel: name },
    el('div', { className: 'viewer-bar' }, back, el('strong', { textContent: name }), counter, minus, plus), box);
  view.setAttribute('aria-modal', 'true');
  const behind = [document.querySelector('header'), document.querySelector('main')];
  const focused = document.activeElement;
  behind.forEach(e => { e.inert = true; });
  document.body.append(view);
  back.focus({ preventScroll: true });

  let closed = false, task = null, zoom = 1, timer = 0, pages = [];
  const ratio = () => Math.min(devicePixelRatio || 1, 3);
  const fit = () => box.clientWidth - 12;

  function layout() {
    for (const p of pages) {
      p.div.style.width = fit() * zoom + 'px';
      p.div.style.height = fit() * zoom * p.height / p.width + 'px';
    }
    minus.disabled = zoom <= 1;
    plus.disabled = zoom >= MAX_ZOOM;
  }

  /** Меняет масштаб так, чтобы точка листа под (x, y) осталась на месте. */
  function setZoom(next, x, y) {
    next = Math.min(MAX_ZOOM, Math.max(1, next));
    if (!pages.length || next === zoom) return;
    const near = pages.reduce((best, p) => {
      const r = p.div.getBoundingClientRect();
      const d = Math.max(r.top - y, y - r.bottom, 0);
      return !best || d < best.d ? { p, r, d } : best;
    }, null);
    const fx = (x - near.r.left) / near.r.width, fy = (y - near.r.top) / near.r.height;
    zoom = next;
    layout();
    const r = near.p.div.getBoundingClientRect();
    box.scrollLeft += r.left + fx * r.width - x;
    box.scrollTop += r.top + fy * r.height - y;
    later();
  }
  function step(k) {
    const r = box.getBoundingClientRect();
    setZoom(zoom * k, r.left + r.width / 2, r.top + r.height / 2);
  }

  /** Рисует участок листа (в точках экрана) на новом холсте и меняет им прежний. */
  async function draw(p, slot, scale, x, y, w, h, place) {
    p[slot + 'Task']?.cancel();
    const canvas = el('canvas', { className: slot });
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    place?.(canvas.style);
    const job = p.page.render({ canvas, viewport: p.page.getViewport({ scale }), transform: [1, 0, 0, 1, -x, -y] });
    p[slot + 'Task'] = job;
    try { await job.promise; } catch (e) {
      if (e?.name !== 'RenderingCancelledException') console.error(e);
      return false;
    }
    if (closed || p[slot + 'Task'] !== job) return false;
    drop(p, slot);
    p[slot] = canvas;
    p.div.append(canvas);
    return true;
  }
  function drop(p, slot) {
    p[slot + 'Task']?.cancel();
    p[slot + 'Task'] = null;
    if (!p[slot]) return;
    p[slot].width = p[slot].height = 0; // Safari держит память холста, пока размер не сброшен
    p[slot].remove();
    p[slot] = null;
  }

  function refresh() {
    if (closed) return;
    const b = box.getBoundingClientRect();
    let current = 0, seen = 0;
    pages.forEach((p, i) => {
      const r = p.div.getBoundingClientRect();
      const visible = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
      if (visible > seen) { seen = visible; current = i; }
      if (r.bottom < b.top - b.height || r.top > b.bottom + b.height) {
        drop(p, 'whole'); drop(p, 'detail');
        p.wholeWidth = 0;
        return;
      }
      const full = Math.min(fit() * ratio(), Math.sqrt(MAX_PIXELS * p.width / p.height));
      if (p.wholeWidth !== full) {
        p.wholeWidth = full;
        draw(p, 'whole', full / p.width, 0, 0, full, full * p.height / p.width);
      }
      if (visible <= 0 || r.width * ratio() <= full * 1.05) return drop(p, 'detail');
      const left = Math.max(0, b.left - r.left), top = Math.max(0, b.top - r.top);
      const w = Math.min(r.right, b.right) - Math.max(r.left, b.left), h = visible;
      const k = Math.min(ratio(), Math.sqrt(MAX_PIXELS / (w * h)));
      draw(p, 'detail', r.width * k / p.width, left * k, top * k, w * k, h * k, s => {
        // Доли листа: при следующем увеличении участок растягивается вместе с ним.
        s.left = left / r.width * 100 + '%'; s.top = top / r.height * 100 + '%';
        s.width = w / r.width * 100 + '%'; s.height = h / r.height * 100 + '%';
      });
    });
    counter.textContent = pages.length > 1 ? `${current + 1} / ${pages.length}` : '';
  }
  function later() { clearTimeout(timer); timer = setTimeout(refresh, 120); }

  // Щипок. Одним пальцем лист двигает сам браузер.
  let pinch = null, tap = null;
  const spread = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  box.addEventListener('touchstart', e => {
    if (e.touches.length === 2) { pinch = { start: spread(e.touches) || 1, zoom }; tap = null; }
  }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const [a, b] = e.touches;
    setZoom(pinch.zoom * spread(e.touches) / pinch.start, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
  }, { passive: false });
  box.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
  box.addEventListener('touchcancel', () => { pinch = null; });
  // Двойное касание: увеличить место под пальцем или вернуть лист целиком.
  box.addEventListener('click', e => {
    const again = tap && e.timeStamp - tap.time < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 30;
    tap = again ? null : { time: e.timeStamp, x: e.clientX, y: e.clientY };
    if (again) setZoom(zoom > 1 ? 1 : 3, e.clientX, e.clientY);
  });
  box.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(zoom * Math.exp(-e.deltaY / 300), e.clientX, e.clientY);
  }, { passive: false });
  box.addEventListener('scroll', later, { passive: true });
  const key = e => { if (e.key === 'Escape') close(); };
  addEventListener('keydown', key);
  const size = new ResizeObserver(() => { if (pages.length) { layout(); later(); } });
  size.observe(box);

  (async () => {
    try {
      const [lib, data] = await Promise.all([loadLibrary(), read()]);
      if (closed) return;
      task = lib.getDocument({
        data, cMapUrl: VENDOR + 'cmaps/', cMapPacked: true,
        standardFontDataUrl: VENDOR + 'standard_fonts/', wasmUrl: VENDOR + 'wasm/',
      });
      let doc;
      try { doc = await task.promise; } catch (e) {
        if (closed) return;
        throw new Error(e?.name === 'PasswordException' ? 'PDF защищён паролем.' : 'Файл повреждён или это не PDF.');
      }
      const found = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
      if (closed) return;
      pages = found.map(page => {
        const { width, height } = page.getViewport({ scale: 1 });
        return { page, width, height, div: el('div', { className: 'sheet' }) };
      });
      sheets.replaceChildren(...pages.map(p => p.div));
      layout();
      refresh();
    } catch (e) {
      if (!closed) sheets.replaceChildren(failed(e));
    }
  })();

  return () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    size.disconnect();
    removeEventListener('keydown', key);
    for (const p of pages) { drop(p, 'whole'); drop(p, 'detail'); }
    task?.destroy();
    view.remove();
    behind.forEach(e => { e.inert = false; });
    focused?.focus?.({ preventScroll: true });
  };
}
