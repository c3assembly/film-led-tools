(() => {
  'use strict';

  const OUT_W = 3200;
  const OUT_H = 1920;
  const MAX_HISTORY = 50;
  const DEFAULTS = Object.freeze({ brightness: 100, x: 0, y: 0, scale: 100 });
  const KEYS = Object.keys(DEFAULTS);

  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');
  const frame = document.getElementById('frame');
  const emptyMsg = document.getElementById('empty');
  const fileInput = document.getElementById('file');
  const filenameEl = document.getElementById('filename');
  const undoBtn = document.getElementById('undo');
  const resetBtn = document.getElementById('reset');
  const exportBtn = document.getElementById('export');

  let state = { ...DEFAULTS };
  let image = null;
  let imageName = 'image';
  let history = [];   // snapshots of state before each adjustment
  let pending = null; // snapshot taken when the current adjustment started

  // ctx.filter is missing in older Safari; fall back to a pixel loop there.
  const hasCtxFilter = (() => {
    const c = document.createElement('canvas').getContext('2d');
    c.filter = 'brightness(50%)';
    return c.filter === 'brightness(50%)';
  })();

  // ---------- Controls ----------
  const controls = {};
  document.querySelectorAll('.control').forEach((el) => {
    const key = el.dataset.key;
    const range = el.querySelector('input[type=range]');
    const number = el.querySelector('input[type=number]');
    const resetOne = el.querySelector('.reset-one');
    controls[key] = { range, number, resetOne, min: Number(range.min), max: Number(range.max) };
    resetOne.addEventListener('click', () => resetKey(key));

    const onInput = (raw) => {
      const v = Number(raw);
      if (raw === '' || !Number.isFinite(v)) return;
      beginEdit();
      setValue(key, v);
    };
    range.addEventListener('input', () => onInput(range.value));
    number.addEventListener('input', () => onInput(number.value));
    // 'change' fires on slider release, or when a number entry is committed.
    range.addEventListener('change', commitEdit);
    number.addEventListener('change', () => { syncControls(); commitEdit(); });
  });

  function clamp(key, v) {
    const { min, max } = controls[key];
    return Math.min(max, Math.max(min, Math.round(v)));
  }

  function setValue(key, v) {
    state[key] = clamp(key, v);
    syncControls(key);
    scheduleRender();
  }

  function syncControls(skipNumberFor) {
    for (const key of KEYS) {
      const c = controls[key];
      c.range.value = state[key];
      // Don't overwrite a number field while it is being typed into.
      if (key !== skipNumberFor || document.activeElement !== c.number) {
        c.number.value = state[key];
      }
    }
  }

  // ---------- Undo ----------
  function sameState(a, b) {
    return KEYS.every((k) => a[k] === b[k]);
  }

  function beginEdit() {
    if (!pending) pending = { ...state };
  }

  function commitEdit() {
    if (!pending) return;
    if (!sameState(pending, state)) {
      history.push(pending);
      if (history.length > MAX_HISTORY) history.shift();
    }
    pending = null;
    updateButtons();
  }

  function undo() {
    commitEdit();
    if (!history.length) return;
    state = history.pop();
    syncControls();
    scheduleRender();
    updateButtons();
  }

  function reset() {
    commitEdit();
    beginEdit();
    state = { ...DEFAULTS };
    syncControls();
    scheduleRender();
    commitEdit();
  }

  function resetKey(key) {
    commitEdit();
    beginEdit();
    setValue(key, DEFAULTS[key]);
    commitEdit();
  }

  function updateButtons() {
    undoBtn.disabled = history.length === 0;
    undoBtn.dataset.count = String(history.length);
    undoBtn.title = history.length
      ? `Undo (Ctrl/⌘+Z): ${history.length} step${history.length === 1 ? '' : 's'} available`
      : 'Undo (Ctrl/⌘+Z)';
    resetBtn.disabled = !image || sameState(state, DEFAULTS);
    for (const key of KEYS) controls[key].resetOne.disabled = !image || state[key] === DEFAULTS[key];
    exportBtn.disabled = !image;
  }

  undoBtn.addEventListener('click', undo);
  resetBtn.addEventListener('click', reset);
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
    }
  });

  // ---------- Rendering ----------
  let rafId = 0;
  function scheduleRender() {
    if (!rafId) rafId = requestAnimationFrame(() => { rafId = 0; render(); });
    updateButtons();
  }

  function render() {
    ctx.filter = 'none';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, OUT_W, OUT_H);
    if (!image) return;

    const iw = image.naturalWidth;
    const ih = image.naturalHeight;
    const cover = Math.max(OUT_W / iw, OUT_H / ih); // 100% = fill the frame
    const s = cover * (state.scale / 100);
    const dw = iw * s;
    const dh = ih * s;
    const dx = (OUT_W - dw) / 2 + state.x;
    const dy = (OUT_H - dh) / 2 - state.y; // positive y moves the image up

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (hasCtxFilter) {
      ctx.filter = `brightness(${state.brightness}%)`;
      ctx.drawImage(image, dx, dy, dw, dh);
      ctx.filter = 'none';
    } else {
      ctx.drawImage(image, dx, dy, dw, dh);
      if (state.brightness !== 100) applyBrightnessFallback(state.brightness / 100);
    }
  }

  function applyBrightnessFallback(f) {
    const img = ctx.getImageData(0, 0, OUT_W, OUT_H);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = d[i] * f;         // Uint8ClampedArray clamps to 0..255
      d[i + 1] = d[i + 1] * f;
      d[i + 2] = d[i + 2] * f;
    }
    ctx.putImageData(img, 0, 0);
  }

  // ---------- Loading ----------
  function loadFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      image = img;
      imageName = file.name.replace(/\.[^.]+$/, '') || 'image';
      filenameEl.textContent = `${file.name} · ${img.naturalWidth}×${img.naturalHeight}`;
      filenameEl.title = file.name;
      emptyMsg.hidden = true;
      state = { ...DEFAULTS };
      history = [];
      pending = null;
      syncControls();
      scheduleRender();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      alert(`Could not open ${file.name} as an image.`);
    };
    img.src = url;
  }

  fileInput.addEventListener('change', () => {
    loadFile(fileInput.files[0]);
    fileInput.value = '';
  });

  frame.addEventListener('dragover', (e) => {
    e.preventDefault();
    frame.classList.add('dropping');
  });
  frame.addEventListener('dragleave', () => frame.classList.remove('dropping'));
  frame.addEventListener('drop', (e) => {
    e.preventDefault();
    frame.classList.remove('dropping');
    loadFile(e.dataTransfer.files[0]);
  });

  // ---------- Drag to pan ----------
  let drag = null;
  frame.addEventListener('pointerdown', (e) => {
    if (!image || e.button !== 0) return;
    frame.setPointerCapture(e.pointerId);
    frame.classList.add('dragging');
    drag = { px: e.clientX, py: e.clientY, x: state.x, y: state.y };
  });
  frame.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const ratio = OUT_W / frame.clientWidth; // CSS px -> output px
    beginEdit();
    setValue('x', drag.x + (e.clientX - drag.px) * ratio);
    setValue('y', drag.y - (e.clientY - drag.py) * ratio); // screen y grows downward
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    frame.classList.remove('dragging');
    commitEdit();
  };
  frame.addEventListener('pointerup', endDrag);
  frame.addEventListener('pointercancel', endDrag);

  // ---------- Export ----------
  // e.g. stage_3200x1920_b130_x200_y-150_s85.png (values as shown in the UI; +y = up)
  function exportFileName() {
    const { brightness: b, x, y, scale: s } = state;
    return `${imageName}_${OUT_W}x${OUT_H}_b${b}_x${x}_y${y}_s${s}.png`;
  }

  exportBtn.addEventListener('click', () => {
    if (!image) return;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    render(); // make sure the canvas reflects the latest state
    canvas.toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = exportFileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, 'image/png');
  });

  // ---------- Init ----------
  syncControls();
  render();
  updateButtons();
})();
