/* Riddhi Weds Darshan - Gujarati Wedding Invitation Submit Form */

(() => {
  const E = window.InviteEngine;

  const state = {
    serverMode: false,
    currentPdfName: '',
    basePdfBytes: null,
    pdfJsDoc: null,
    numPages: 0,
    activePageIndex: 0,
    pageDimensions: [],
    savedPageConfigs: {},
    fontFamily: 'Noto Serif Gujarati',
    fontWeight: '600',
    color: '#6E1F1A',
    lastGeneratedBlob: null,
    lastGeneratedName: '',
    history: [],
    renderTask: null
  };

  const $ = (id) => document.getElementById(id);

  function getSlotConfig(pageIndex) {
    const saved = state.savedPageConfigs?.[state.currentPdfName]?.[pageIndex];
    if (saved) return saved;
    return E.getPresetForPdf(state.currentPdfName, pageIndex, state.numPages);
  }

  function loadSavedSettings() {
    try {
      const raw = localStorage.getItem(E.STORAGE_KEY_SETTINGS);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.pageConfigs) state.savedPageConfigs = parsed.pageConfigs;
      if (parsed.style?.fontFamily) state.fontFamily = parsed.style.fontFamily;
      if (parsed.style?.fontWeight) state.fontWeight = parsed.style.fontWeight;
      if (parsed.style?.color) state.color = parsed.style.color;
    } catch {
      // ignore corrupted storage
    }
  }

  async function detectModeAndLoadPdf() {
    const badge = $('formModeBadge');
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.ok) {
          state.serverMode = true;
          badge.textContent = 'Local Mode (Saves to Folder + Download)';
          badge.className = 'status-pill status-ok';
          $('btnOpenGeneratedFolder').classList.remove('hidden');

          const pdfRes = await fetch('/api/pdfs', { cache: 'no-store' });
          const pdfData = await pdfRes.json();
          const pdfs = pdfData.pdfs || [];
          if (pdfs.length > 0) {
            const preferred =
              pdfs.find((p) => p.name.toLowerCase().includes('parmar')) ||
              pdfs.find((p) => p.name.toLowerCase().includes('riddhi')) ||
              pdfs[0];
            const fileRes = await fetch('/pdfs/' + encodeURIComponent(preferred.name));
            if (fileRes.ok) {
              await loadPdfBytes(new Uint8Array(await fileRes.arrayBuffer()), preferred.name);
              return;
            }
          }
        }
      }
    } catch {
      // Static web hosting mode
    }

    if (!state.serverMode) {
      badge.textContent = 'Live Web Mode (Instant Download)';
      badge.className = 'status-pill status-ok';
    }

    // 1. Check IndexedDB cache first for instant repeat load (and cross-page sharing)
    const cached = await E.loadCustomPdfFromDb();

    // 2. Try bundled static PDFs (PARMAR.pdf, Riddhi_Weds_Darshan.pdf)
    for (const item of E.STATIC_PDF_CANDIDATES) {
      for (const u of item.urls) {
        try {
          const headRes = await fetch(u, { method: 'HEAD' });
          if (!headRes.ok) continue;
          const totalSize = parseInt(headRes.headers.get('content-length') || '0', 10);
          if (
            cached &&
            cached.sourceTag === `static:${item.name}` &&
            (!totalSize || cached.size === totalSize)
          ) {
            await loadPdfBytes(cached.bytes, item.name);
            return;
          }

          $('cardNameDisplay').textContent = `Downloading ${item.name}...`;
          $('cardPagesDisplay').textContent = totalSize
            ? `0% (0.0 / ${(totalSize / (1024 * 1024)).toFixed(1)} MB)`
            : 'Downloading card PDF...';

          const bytes = await E.fetchPdfWithProgress(u, (loaded, total) => {
            const mbL = (loaded / (1024 * 1024)).toFixed(1);
            if (total > 0) {
              const pct = Math.min(100, Math.round((loaded / total) * 100));
              const mbT = (total / (1024 * 1024)).toFixed(1);
              $('cardPagesDisplay').textContent = `${pct}% (${mbL} / ${mbT} MB) • Cached after first load`;
            } else {
              $('cardPagesDisplay').textContent = `${mbL} MB downloaded...`;
            }
          });
          await E.saveCustomPdfToDb(item.name, bytes, `static:${item.name}`);
          await loadPdfBytes(bytes, item.name);
          return;
        } catch {
          // try next
        }
      }
    }

    // 3. Fallback to any user-uploaded custom PDF in IndexedDB
    if (cached) {
      await loadPdfBytes(cached.bytes, cached.name);
      return;
    }

    // 3. Prompt user to select their PDF once
    $('cardNameDisplay').textContent = 'No PDF loaded yet';
    $('cardPagesDisplay').textContent = 'Click "Select / Change PDF" to load your card';
    $('pdfMissingNotice').classList.remove('hidden');
  }

  async function loadPdfBytes(bytes, pdfName) {
    state.currentPdfName = pdfName;
    state.basePdfBytes = bytes;
    $('pdfMissingNotice').classList.add('hidden');

    const loadingTask = window.pdfjsLib.getDocument({ data: bytes.slice() });
    state.pdfJsDoc = await loadingTask.promise;
    state.numPages = state.pdfJsDoc.numPages;

    $('cardNameDisplay').textContent = pdfName;
    $('cardPagesDisplay').textContent = `${state.numPages} Pages • Blank slots ready`;

    state.pageDimensions = [];
    for (let i = 1; i <= state.numPages; i++) {
      const page = await state.pdfJsDoc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      state.pageDimensions.push({ width: vp.width, height: vp.height });
    }

    let firstEnabled = 0;
    for (let i = 0; i < state.numPages; i++) {
      if (getSlotConfig(i).enabled) {
        firstEnabled = i;
        break;
      }
    }
    state.activePageIndex = firstEnabled;
    renderPageTabs();
    await renderPreviewPage();
  }

  function renderPageTabs() {
    const container = $('formPageTabs');
    container.innerHTML = '';
    for (let i = 0; i < state.numPages; i++) {
      const cfg = getSlotConfig(i);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `page-pill ${i === state.activePageIndex ? 'active' : ''} ${cfg.enabled ? 'enabled' : ''}`;
      btn.innerHTML = `<span class="page-dot"></span>Page ${i + 1}`;
      btn.addEventListener('click', async () => {
        state.activePageIndex = i;
        renderPageTabs();
        await renderPreviewPage();
      });
      container.appendChild(btn);
    }
  }

  async function renderPreviewPage() {
    if (!state.pdfJsDoc) return;
    const page = await state.pdfJsDoc.getPage(state.activePageIndex + 1);
    const baseVp = page.getViewport({ scale: 1 });
    const wrap = $('formPdfCanvas').closest('.preview-body');
    const availW = wrap ? Math.max(240, wrap.clientWidth - 24) : 620;
    const targetCssWidth = Math.min(620, availW);
    const cssScale = targetCssWidth / baseVp.width;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const renderVp = page.getViewport({ scale: cssScale * dpr });
    const pdfCanvas = $('formPdfCanvas');
    const overlayCanvas = $('formOverlayCanvas');

    pdfCanvas.width = Math.round(renderVp.width);
    pdfCanvas.height = Math.round(renderVp.height);
    pdfCanvas.style.width = `${Math.round(baseVp.width * cssScale)}px`;
    pdfCanvas.style.height = `${Math.round(baseVp.height * cssScale)}px`;

    overlayCanvas.width = pdfCanvas.width;
    overlayCanvas.height = pdfCanvas.height;

    const ctx = pdfCanvas.getContext('2d');
    if (state.renderTask) {
      try {
        state.renderTask.cancel();
      } catch {
        // ignore
      }
    }
    state.renderTask = page.render({ canvasContext: ctx, viewport: renderVp });
    try {
      await state.renderTask.promise;
    } catch (err) {
      if (err && err.name === 'RenderingCancelledException') return;
      throw err;
    }

    renderOverlay();
  }

  function getFormGuest() {
    const rawName = $('formGuestName').value.trim();
    const rawLine2 = $('formLine2').value.trim();
    return {
      name: rawName || 'શ્રી રમેશભાઈ મગનભાઈ પટેલ',
      line2: rawName ? rawLine2 : rawLine2 || 'સહપરિવાર, રાજકોટ'
    };
  }

  function getStyleCfg() {
    return {
      fontFamily: state.fontFamily,
      fontWeight: state.fontWeight,
      color: state.color
    };
  }

  function renderOverlay() {
    const overlayCanvas = $('formOverlayCanvas');
    const ctx = overlayCanvas.getContext('2d');
    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    const dims = state.pageDimensions[state.activePageIndex];
    if (!dims) return;

    const slotCfg = getSlotConfig(state.activePageIndex);
    if (!slotCfg.enabled) return;

    const guest = getFormGuest();
    const scaleX = overlayCanvas.width / dims.width;
    const scaleY = overlayCanvas.height / dims.height;
    const styleCfg = getStyleCfg();

    ctx.save();
    ctx.scale(scaleX, scaleY);
    const layout = E.computeTextLayout(ctx, dims.width, dims.height, slotCfg, guest.name, guest.line2, styleCfg);
    E.drawLayoutLines(ctx, layout, styleCfg);
    ctx.restore();
  }

  function updateShareButtonVisibility(blob, fileName) {
    const shareBtn = $('btnShareLast');
    try {
      const file = new File([blob], fileName, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        shareBtn.classList.remove('hidden');
        return;
      }
    } catch {
      // File constructor / Web Share not supported
    }
    shareBtn.classList.add('hidden');
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    if (!state.basePdfBytes) {
      E.showToast('Please select your invitation PDF file first.', 'error');
      return;
    }
    const rawName = $('formGuestName').value.trim();
    if (!rawName) {
      E.showToast('Please enter the guest full name in Gujarati.', 'error');
      return;
    }

    const btn = $('btnFormGenerate');
    btn.disabled = true;
    btn.textContent = 'Generating Invitation...';

    try {
      await document.fonts.ready;
      const pdfDoc = await window.PDFLib.PDFDocument.load(state.basePdfBytes);
      const pages = pdfDoc.getPages();
      const line2 = $('formLine2').value.trim();
      const styleCfg = getStyleCfg();

      for (let i = 0; i < pages.length; i++) {
        const cfg = getSlotConfig(i);
        if (!cfg.enabled) continue;
        const page = pages[i];
        const { width, height } = page.getSize();
        const overlay = await E.renderSlotToPngBytes(width, height, cfg, rawName, line2, styleCfg);
        const pngImage = await pdfDoc.embedPng(overlay.pngBytes);
        page.drawImage(pngImage, {
          x: overlay.xPt,
          y: overlay.yPdfPt,
          width: overlay.widthPt,
          height: overlay.heightPt
        });
      }

      const outBytes = await pdfDoc.save();
      const safeName = rawName.replace(/[\\/:*?"<>|]/g, '_');
      const fileName = `${safeName}.pdf`;
      const blob = new Blob([outBytes], { type: 'application/pdf' });

      state.lastGeneratedBlob = blob;
      state.lastGeneratedName = fileName;

      if (state.serverMode) {
        await fetch('/api/save', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/pdf',
            'X-Filename-B64': E.encodeB64Utf8(fileName),
            'X-Subfolder-B64': E.encodeB64Utf8('Form_Generated')
          },
          body: outBytes
        });
        $('resultTitle').textContent = `Saved to Generated_Invitations\\Form_Generated\\${fileName}`;
      } else {
        $('resultTitle').textContent = `Invitation ready: ${fileName}`;
      }

      E.triggerBrowserDownload(blob, fileName);
      updateShareButtonVisibility(blob, fileName);
      $('resultBox').classList.remove('hidden');

      state.history.unshift({ fileName, blob, guestName: rawName });
      renderHistory();
      E.showToast(`Generated ${fileName}`, 'success');
    } catch (err) {
      E.showToast('Failed to generate PDF: ' + err.message, 'error');
      console.error(err);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Generate Invitation PDF';
    }
  }

  function renderHistory() {
    if (state.history.length === 0) return;
    $('recentHistory').classList.remove('hidden');
    const wrap = $('historyItems');
    wrap.innerHTML = '';
    state.history.slice(0, 8).forEach((item) => {
      const row = document.createElement('div');
      row.className = 'history-item';
      const label = document.createElement('span');
      label.textContent = item.guestName;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-xs';
      btn.textContent = 'Download';
      btn.addEventListener('click', () => E.triggerBrowserDownload(item.blob, item.fileName));
      row.append(label, btn);
      wrap.appendChild(row);
    });
  }

  function bindEvents() {
    $('formCustomPdfInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      await E.saveCustomPdfToDb(file.name, bytes);
      await loadPdfBytes(bytes, file.name);
      E.showToast(`Loaded ${file.name}`, 'success');
      e.target.value = '';
    });

    $('formGuestName').addEventListener('input', renderOverlay);
    $('formLine2').addEventListener('input', renderOverlay);

    document.querySelectorAll('.chip-btn[data-prefix]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = $('formGuestName');
        const p = btn.dataset.prefix;
        if (!inp.value.startsWith(p)) {
          inp.value = p + inp.value.trimStart();
        }
        inp.focus();
        renderOverlay();
      });
    });

    document.querySelectorAll('.chip-btn[data-line2]').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('formLine2').value = btn.dataset.line2;
        renderOverlay();
      });
    });

    $('formFontFamily').addEventListener('change', (e) => {
      state.fontFamily = e.target.value;
      document.fonts.ready.then(renderOverlay);
    });

    $('formColor').addEventListener('change', (e) => {
      state.color = e.target.value;
      renderOverlay();
    });

    $('inviteSubmitForm').addEventListener('submit', handleFormSubmit);

    $('btnDownloadLast').addEventListener('click', () => {
      if (state.lastGeneratedBlob) {
        E.triggerBrowserDownload(state.lastGeneratedBlob, state.lastGeneratedName);
      }
    });

    $('btnShareLast').addEventListener('click', async () => {
      if (!state.lastGeneratedBlob || !navigator.share) return;
      try {
        const file = new File([state.lastGeneratedBlob], state.lastGeneratedName, { type: 'application/pdf' });
        await navigator.share({
          title: 'Riddhi Weds Darshan — Wedding Invitation',
          files: [file]
        });
      } catch (err) {
        if (err && err.name !== 'AbortError') {
          E.showToast('Share cancelled or unavailable.', 'info');
        }
      }
    });

    $('btnOpenGeneratedFolder').addEventListener('click', async () => {
      try {
        await fetch('/api/open-output', {
          method: 'POST',
          headers: { 'X-Subfolder-B64': E.encodeB64Utf8('Form_Generated') }
        });
      } catch {
        // ignore
      }
    });

    $('btnResetForm').addEventListener('click', () => {
      $('formGuestName').value = '';
      $('formLine2').value = '';
      $('resultBox').classList.add('hidden');
      $('formGuestName').focus();
      renderOverlay();
    });

    let resizeTimer = null;
    let lastWinW = window.innerWidth;
    window.addEventListener('resize', () => {
      if (Math.abs(window.innerWidth - lastWinW) < 12) return;
      lastWinW = window.innerWidth;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        renderPreviewPage();
      }, 220);
    });
  }

  async function init() {
    loadSavedSettings();
    $('formFontFamily').value = state.fontFamily;
    $('formColor').value = state.color;
    bindEvents();

    try {
      await window.__libLoadPromises;
    } catch (err) {
      E.showToast('Could not load PDF libraries. Check internet connection.', 'error');
      return;
    }

    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(renderOverlay);
    }

    await detectModeAndLoadPdf();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
