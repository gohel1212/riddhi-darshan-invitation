/* Shared Gujarati Text Layout, PDF Storage, and Export Engine */
(() => {
  const EXPORT_DPI_SCALE = 4; // 4x = 288 DPI crisp Gujarati rendering
  const STORAGE_KEY_GUESTS = 'parmar_inv_guests_v1';
  const STORAGE_KEY_SETTINGS = 'parmar_inv_settings_v2';
  const IDB_NAME = 'riddhi_darshan_inv_db_v1';
  const IDB_STORE = 'pdfs';
  const IDB_KEY_ACTIVE = 'active_custom_pdf';

  const DEFAULT_PARMAR_SLOTS = {
    0: {
      enabled: true,
      xPct: 31.5,
      yPct: 51.6,
      maxWidthPct: 45.5,
      line2XPct: 25.6,
      line2MaxWidthPct: 51.4,
      lineGapPct: 3.45,
      overflowMode: 'wrap',
      includeLine2: true,
      fontSizePt: 13.5,
      align: 'left'
    },
    2: {
      enabled: true,
      xPct: 43.8,
      yPct: 24.6,
      maxWidthPct: 47.0,
      line2XPct: 43.8,
      line2MaxWidthPct: 47.0,
      lineGapPct: 2.6,
      overflowMode: 'shrink',
      includeLine2: true,
      fontSizePt: 12.5,
      align: 'left'
    }
  };

  const PDF_PRESETS = {
    'PARMAR.pdf': DEFAULT_PARMAR_SLOTS,
    'Riddhi_Weds_Darshan.pdf': DEFAULT_PARMAR_SLOTS,
    'Riddhi Weds Darshan.pdf': DEFAULT_PARMAR_SLOTS
  };

  const STATIC_PDF_CANDIDATES = [
    { name: 'PARMAR.pdf', urls: ['./PARMAR.pdf', '../PARMAR.pdf'] },
    { name: 'Riddhi_Weds_Darshan.pdf', urls: ['./Riddhi_Weds_Darshan.pdf', '../Riddhi_Weds_Darshan.pdf'] }
  ];

  function defaultSlotConfig() {
    return {
      enabled: false,
      xPct: 25,
      yPct: 45,
      maxWidthPct: 55,
      line2XPct: 22,
      line2MaxWidthPct: 56,
      lineGapPct: 3.8,
      overflowMode: 'shrink',
      includeLine2: true,
      fontSizePt: 14,
      align: 'left'
    };
  }

  function getPresetForPdf(pdfName, pageIndex, totalPages) {
    if (PDF_PRESETS[pdfName] && PDF_PRESETS[pdfName][pageIndex]) {
      return { ...defaultSlotConfig(), ...PDF_PRESETS[pdfName][pageIndex] };
    }
    // Any 4-page Parmar card PDF uploaded manually gets the calibrated Parmar presets automatically
    if (totalPages === 4 && DEFAULT_PARMAR_SLOTS[pageIndex]) {
      return { ...defaultSlotConfig(), ...DEFAULT_PARMAR_SLOTS[pageIndex] };
    }
    return defaultSlotConfig();
  }

  function encodeB64Utf8(str) {
    const bytes = new TextEncoder().encode(str || '');
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }

  function showToast(msg, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  function triggerBrowserDownload(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function makeFontString(fontSizePt, styleCfg) {
    const weight = styleCfg.fontWeight || '600';
    const fam = styleCfg.fontFamily || 'Noto Serif Gujarati';
    return `${weight} ${fontSizePt}px "${fam}", "Nirmala UI", "Shruti", sans-serif`;
  }

  function wrapParagraph(ctx, text, firstLineMaxPt, nextLineMaxPt, isFirstGlobalLine) {
    const words = text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const lines = [];
    let current = '';
    let maxForCurrent = isFirstGlobalLine ? firstLineMaxPt : nextLineMaxPt;

    for (const w of words) {
      const candidate = current ? current + ' ' + w : w;
      if (ctx.measureText(candidate).width <= maxForCurrent || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = w;
        maxForCurrent = nextLineMaxPt;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function computeTextLayout(ctx, pageWidthPt, pageHeightPt, slotCfg, mainText, line2Text, styleCfg) {
    const align = slotCfg.align || 'left';
    const baseFontSize = Number(slotCfg.fontSizePt) || 14;
    const x1Pt = (Number(slotCfg.xPct) / 100) * pageWidthPt;
    const y1Pt = (Number(slotCfg.yPct) / 100) * pageHeightPt;
    const maxW1Pt = Math.max(30, (Number(slotCfg.maxWidthPct) / 100) * pageWidthPt);
    const x2Pt = (Number(slotCfg.line2XPct ?? slotCfg.xPct) / 100) * pageWidthPt;
    const maxW2Pt = Math.max(30, (Number(slotCfg.line2MaxWidthPct ?? slotCfg.maxWidthPct) / 100) * pageWidthPt);
    const lineGapPt = (Number(slotCfg.lineGapPct) / 100) * pageHeightPt;

    const cleanMain = (mainText || '').trim();
    const cleanSub = slotCfg.includeLine2 !== false ? (line2Text || '').trim() : '';
    const overflowMode = slotCfg.overflowMode || 'shrink';

    const lines = [];
    if (overflowMode === 'wrap') {
      ctx.font = makeFontString(baseFontSize, styleCfg);
      const wrappedMain = wrapParagraph(ctx, cleanMain, maxW1Pt, maxW2Pt, true);
      const allLineTexts = [...wrappedMain];

      if (cleanSub) {
        allLineTexts.push(...wrapParagraph(ctx, cleanSub, maxW2Pt, maxW2Pt, false));
      }

      allLineTexts.forEach((txt, idx) => {
        const lx = idx === 0 ? x1Pt : x2Pt;
        const lMaxW = idx === 0 ? maxW1Pt : maxW2Pt;
        let fSize = baseFontSize;
        ctx.font = makeFontString(fSize, styleCfg);
        const w = ctx.measureText(txt).width;
        if (w > lMaxW && w > 0) {
          fSize = Math.max(7, baseFontSize * (lMaxW / w));
        }
        lines.push({
          text: txt,
          xPt: lx,
          yPt: y1Pt + idx * lineGapPt,
          maxWPt: lMaxW,
          fontSizePt: fSize
        });
      });
    } else {
      const combined = cleanSub ? `${cleanMain}, ${cleanSub}` : cleanMain;
      let fSize = baseFontSize;
      ctx.font = makeFontString(fSize, styleCfg);
      const w = ctx.measureText(combined).width;
      if (w > maxW1Pt && w > 0) {
        fSize = Math.max(6.5, baseFontSize * (maxW1Pt / w));
      }
      lines.push({
        text: combined,
        xPt: x1Pt,
        yPt: y1Pt,
        maxWPt: maxW1Pt,
        fontSizePt: fSize
      });
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const ln of lines) {
      ctx.font = makeFontString(ln.fontSizePt, styleCfg);
      const m = ctx.measureText(ln.text);
      const w = m.width;
      const asc = m.actualBoundingBoxAscent || ln.fontSizePt * 0.95;
      const desc = m.actualBoundingBoxDescent || ln.fontSizePt * 0.35;
      let left = ln.xPt;
      if (align === 'center') left = ln.xPt + (ln.maxWPt - w) / 2;
      minX = Math.min(minX, left);
      maxX = Math.max(maxX, left + w);
      minY = Math.min(minY, ln.yPt - asc);
      maxY = Math.max(maxY, ln.yPt + desc);
    }

    if (!isFinite(minX)) {
      minX = x1Pt;
      maxX = x1Pt + 10;
      minY = y1Pt - 12;
      maxY = y1Pt + 4;
    }

    return { lines, align, bounds: { minX, maxX, minY, maxY } };
  }

  function drawLayoutLines(ctx, layout, styleCfg) {
    ctx.fillStyle = styleCfg.color || '#6E1F1A';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';

    for (const ln of layout.lines) {
      ctx.font = makeFontString(ln.fontSizePt, styleCfg);
      let drawX = ln.xPt;
      if (layout.align === 'center') {
        const w = ctx.measureText(ln.text).width;
        drawX = ln.xPt + (ln.maxWPt - w) / 2;
      }
      ctx.fillText(ln.text, drawX, ln.yPt);
    }
  }

  async function renderSlotToPngBytes(pageWidthPt, pageHeightPt, slotCfg, mainText, line2Text, styleCfg) {
    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');
    const layout = computeTextLayout(mCtx, pageWidthPt, pageHeightPt, slotCfg, mainText, line2Text, styleCfg);

    const padPt = 14;
    const boxLeftPt = Math.max(0, layout.bounds.minX - padPt);
    const boxTopPt = Math.max(0, layout.bounds.minY - padPt);
    const boxRightPt = Math.min(pageWidthPt, layout.bounds.maxX + padPt);
    const boxBottomPt = Math.min(pageHeightPt, layout.bounds.maxY + padPt);

    const boxWidthPt = Math.max(10, boxRightPt - boxLeftPt);
    const boxHeightPt = Math.max(10, boxBottomPt - boxTopPt);

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(boxWidthPt * EXPORT_DPI_SCALE);
    canvas.height = Math.ceil(boxHeightPt * EXPORT_DPI_SCALE);

    const ctx = canvas.getContext('2d');
    ctx.scale(EXPORT_DPI_SCALE, EXPORT_DPI_SCALE);
    ctx.translate(-boxLeftPt, -boxTopPt);
    drawLayoutLines(ctx, layout, styleCfg);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return {
      pngBytes: new Uint8Array(await blob.arrayBuffer()),
      xPt: boxLeftPt,
      yPdfPt: pageHeightPt - boxTopPt - boxHeightPt,
      widthPt: boxWidthPt,
      heightPt: boxHeightPt
    };
  }

  function openPdfDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveCustomPdfToDb(name, uint8Bytes, sourceTag = 'custom') {
    try {
      const db = await openPdfDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(
          { name, bytes: uint8Bytes.slice(), size: uint8Bytes.byteLength, sourceTag },
          IDB_KEY_ACTIVE
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // ignore IndexedDB errors in private browsing
    }
  }

  async function loadCustomPdfFromDb() {
    try {
      const db = await openPdfDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY_ACTIVE);
        req.onsuccess = () => {
          const val = req.result;
          if (val && val.bytes) {
            resolve({
              name: val.name || 'Custom_Invitation.pdf',
              bytes: new Uint8Array(val.bytes),
              size: val.size || val.bytes.byteLength,
              sourceTag: val.sourceTag || 'custom'
            });
          } else {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function fetchPdfWithProgress(url, onProgress) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = parseInt(res.headers.get('content-length') || '0', 10);

    if (!res.body || !res.body.getReader) {
      const buf = await res.arrayBuffer();
      return new Uint8Array(buf);
    }

    const reader = res.body.getReader();
    const chunks = [];
    let loaded = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      if (onProgress) onProgress(loaded, total);
    }

    const out = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }

  window.InviteEngine = {
    EXPORT_DPI_SCALE,
    STORAGE_KEY_GUESTS,
    STORAGE_KEY_SETTINGS,
    STATIC_PDF_CANDIDATES,
    defaultSlotConfig,
    getPresetForPdf,
    encodeB64Utf8,
    showToast,
    triggerBrowserDownload,
    makeFontString,
    computeTextLayout,
    drawLayoutLines,
    renderSlotToPngBytes,
    saveCustomPdfToDb,
    loadCustomPdfFromDb,
    fetchPdfWithProgress
  };
})();
