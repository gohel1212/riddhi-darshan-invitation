/* Riddhi Weds Darshan - Bulk 150+ Sheet & Manual Generator */

(() => {
  const E = window.InviteEngine;

  const SAMPLE_GUEST = {
    name: 'શ્રી રમેશભાઈ મગનભાઈ પટેલ',
    line2: 'સહપરિવાર, રાજકોટ'
  };

  const state = {
    serverMode: false,
    outputDir: '',
    availablePdfs: [],
    currentPdfName: '',
    basePdfBytes: null,
    pdfJsDoc: null,
    numPages: 0,
    activePageIndex: 0,
    pageDimensions: [],
    pageConfigs: {},
    style: {
      fontFamily: 'Noto Serif Gujarati',
      fontWeight: '600',
      color: '#6E1F1A',
      prefix: '',
      suffix: '',
      fileNaming: 'numbered',
      subfolder: ''
    },
    guests: [],
    previewGuestIndex: 0,
    searchQuery: '',
    sheetRows: [],
    sheetFileName: '',
    isGenerating: false,
    cancelRequested: false,
    renderTask: null
  };

  const $ = (id) => document.getElementById(id);

  function getSlotConfig(pageIndex = state.activePageIndex) {
    const pdfKey = state.currentPdfName || '__custom__';
    if (!state.pageConfigs[pdfKey]) {
      state.pageConfigs[pdfKey] = {};
    }
    if (!state.pageConfigs[pdfKey][pageIndex]) {
      state.pageConfigs[pdfKey][pageIndex] = E.getPresetForPdf(pdfKey, pageIndex, state.numPages);
    }
    return state.pageConfigs[pdfKey][pageIndex];
  }

  function saveStateToStorage() {
    try {
      localStorage.setItem(E.STORAGE_KEY_GUESTS, JSON.stringify(state.guests));
      localStorage.setItem(
        E.STORAGE_KEY_SETTINGS,
        JSON.stringify({
          style: state.style,
          pageConfigs: state.pageConfigs,
          currentPdfName: state.currentPdfName
        })
      );
    } catch {
      // ignore quota errors
    }
  }

  function loadStateFromStorage() {
    try {
      const gRaw = localStorage.getItem(E.STORAGE_KEY_GUESTS);
      if (gRaw) {
        const parsed = JSON.parse(gRaw);
        if (Array.isArray(parsed)) state.guests = parsed;
      }
      const sRaw = localStorage.getItem(E.STORAGE_KEY_SETTINGS);
      if (sRaw) {
        const parsed = JSON.parse(sRaw);
        if (parsed.style) state.style = { ...state.style, ...parsed.style };
        if (parsed.pageConfigs) state.pageConfigs = parsed.pageConfigs;
        if (parsed.currentPdfName) state.currentPdfName = parsed.currentPdfName;
      }
    } catch {
      // ignore corrupted storage
    }
  }

  async function init() {
    loadStateFromStorage();
    bindEvents();
    syncStyleInputs();
    renderGuestTable();

    try {
      await window.__libLoadPromises;
    } catch (err) {
      E.showToast('Failed to load PDF/Excel libraries. Please check internet connection.', 'error');
      console.error(err);
      return;
    }

    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => renderOverlayPreview());
    }

    await detectServerAndLoadPdfs();
  }

  async function detectServerAndLoadPdfs() {
    const badge = $('serverBadge');
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.ok) {
          state.serverMode = true;
          state.outputDir = data.outputDir || '';
          badge.textContent = 'Local Folder Save Ready';
          badge.className = 'status-pill status-ok';

          const pdfRes = await fetch('/api/pdfs', { cache: 'no-store' });
          const pdfData = await pdfRes.json();
          state.availablePdfs = pdfData.pdfs || [];
          populatePdfDropdown();

          if (state.availablePdfs.length > 0) {
            const preferred =
              state.availablePdfs.find((p) => p.name === state.currentPdfName)?.name ||
              state.availablePdfs.find((p) => p.name.toLowerCase().includes('parmar'))?.name ||
              state.availablePdfs[0].name;
            await loadServerPdf(preferred);
            return;
          }
        }
      }
    } catch {
      // Not running behind server.ps1
    }

    if (!state.serverMode) {
      badge.textContent = 'Live Web Mode (Browser / ZIP)';
      badge.className = 'status-pill status-browser';
      $('btnOpenOutput').classList.add('hidden');
    }

    state.availablePdfs = [];
    for (const item of E.STATIC_PDF_CANDIDATES) {
      for (const u of item.urls) {
        try {
          const headRes = await fetch(u, { method: 'HEAD' });
          if (headRes.ok) {
            const sz = parseInt(headRes.headers.get('content-length') || '0', 10);
            state.availablePdfs.push({ name: item.name, size: sz, url: u });
            break;
          }
        } catch {
          // try next
        }
      }
    }

    populatePdfDropdown();
    if (state.availablePdfs.length > 0) {
      const preferred =
        state.availablePdfs.find((p) => p.name === state.currentPdfName) || state.availablePdfs[0];
      await loadStaticPdf(preferred);
      return;
    }

    // Fallback to browser IndexedDB custom PDF
    const cached = await E.loadCustomPdfFromDb();
    if (cached) {
      await loadPdfBytes(cached.bytes, cached.name);
      return;
    }

    E.showToast('Click "Upload Card PDF" above to load your Riddhi Weds Darshan PDF.', 'info');
  }

  async function loadStaticPdf(pdfEntry) {
    const badge = $('serverBadge');
    try {
      const cached = await E.loadCustomPdfFromDb();
      if (
        cached &&
        cached.sourceTag === `static:${pdfEntry.name}` &&
        (!pdfEntry.size || cached.size === pdfEntry.size)
      ) {
        await loadPdfBytes(cached.bytes, pdfEntry.name);
        return;
      }

      const bytes = await E.fetchPdfWithProgress(pdfEntry.url, (loaded, total) => {
        const mbL = (loaded / (1024 * 1024)).toFixed(1);
        if (total > 0) {
          const pct = Math.min(100, Math.round((loaded / total) * 100));
          badge.textContent = `Loading Card ${pct}% (${mbL} MB)`;
        }
      });
      badge.textContent = 'Live Web Mode (Browser / ZIP)';
      await E.saveCustomPdfToDb(pdfEntry.name, bytes, `static:${pdfEntry.name}`);
      await loadPdfBytes(bytes, pdfEntry.name);
    } catch (err) {
      badge.textContent = 'Live Web Mode (Browser / ZIP)';
      E.showToast(`Could not load ${pdfEntry.name}: ${err.message}`, 'error');
    }
  }

  function populatePdfDropdown() {
    const sel = $('pdfTemplateSelect');
    sel.innerHTML = '';
    if (state.availablePdfs.length === 0) {
      const opt = document.createElement('option');
      opt.value = state.currentPdfName || '';
      opt.textContent = state.currentPdfName || '-- Upload Your Card PDF --';
      sel.appendChild(opt);
      return;
    }
    state.availablePdfs.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.name;
      const mb = (p.size / (1024 * 1024)).toFixed(1);
      opt.textContent = `${p.name} (${mb} MB)`;
      sel.appendChild(opt);
    });
    if (state.currentPdfName) {
      sel.value = state.currentPdfName;
    }
  }

  async function loadServerPdf(name) {
    try {
      const res = await fetch('/pdfs/' + encodeURIComponent(name));
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = await res.arrayBuffer();
      await loadPdfBytes(new Uint8Array(buf), name);
    } catch (err) {
      E.showToast(`Could not load ${name}: ${err.message}`, 'error');
    }
  }

  async function loadPdfBytes(uint8Bytes, pdfName) {
    state.currentPdfName = pdfName;
    state.basePdfBytes = uint8Bytes;

    const loadingTask = window.pdfjsLib.getDocument({ data: uint8Bytes.slice() });
    state.pdfJsDoc = await loadingTask.promise;
    state.numPages = state.pdfJsDoc.numPages;

    state.pageDimensions = [];
    for (let i = 1; i <= state.numPages; i++) {
      const page = await state.pdfJsDoc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      state.pageDimensions.push({ width: vp.width, height: vp.height });
    }

    for (let i = 0; i < state.numPages; i++) {
      getSlotConfig(i);
    }

    let firstEnabled = 0;
    for (let i = 0; i < state.numPages; i++) {
      if (getSlotConfig(i).enabled) {
        firstEnabled = i;
        break;
      }
    }
    state.activePageIndex = firstEnabled;

    populatePdfDropdown();
    $('pdfTemplateSelect').value = pdfName;
    renderPageTabs();
    await renderActivePdfPage();
    saveStateToStorage();
  }

  function renderPageTabs() {
    const container = $('pageTabs');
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
        await renderActivePdfPage();
      });
      container.appendChild(btn);
    }

    const activeCfg = getSlotConfig(state.activePageIndex);
    $('chkPageEnabled').checked = !!activeCfg.enabled;
    $('activePageNameLabel').textContent = `Page ${state.activePageIndex + 1}`;
    syncPageControls();
  }

  function syncPageControls() {
    const cfg = getSlotConfig(state.activePageIndex);
    $('ctrlXPct').value = Number(cfg.xPct).toFixed(1);
    $('ctrlYPct').value = Number(cfg.yPct).toFixed(1);
    $('ctrlMaxWidthPct').value = Number(cfg.maxWidthPct).toFixed(1);
    $('ctrlLine2XPct').value = Number(cfg.line2XPct).toFixed(1);
    $('ctrlLineGapPct').value = Number(cfg.lineGapPct).toFixed(1);
    $('ctrlOverflowMode').value = cfg.overflowMode || 'shrink';
    $('chkIncludeLine2OnPage').checked = cfg.includeLine2 !== false;
    $('ctrlFontSize').value = cfg.fontSizePt;
    $('ctrlAlign').value = cfg.align || 'left';
  }

  function syncStyleInputs() {
    $('ctrlFontFamily').value = state.style.fontFamily;
    $('ctrlFontWeight').value = state.style.fontWeight;
    $('ctrlColor').value = state.style.color;
    $('ctrlPrefix').value = state.style.prefix;
    $('ctrlSuffix').value = state.style.suffix;
    $('ctrlFileNaming').value = state.style.fileNaming;
    $('ctrlSubfolder').value = state.style.subfolder;

    document.querySelectorAll('.swatch').forEach((sw) => {
      sw.classList.toggle('active', sw.dataset.color.toLowerCase() === state.style.color.toLowerCase());
    });
  }

  async function renderActivePdfPage() {
    if (!state.pdfJsDoc) return;
    const page = await state.pdfJsDoc.getPage(state.activePageIndex + 1);

    const baseVp = page.getViewport({ scale: 1 });
    const wrap = $('pdfRenderCanvas').closest('.canvas-stage-wrap');
    const availW = wrap ? Math.max(240, wrap.clientWidth - 22) : 680;
    const targetCssWidth = Math.min(680, availW);
    const cssScale = targetCssWidth / baseVp.width;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const renderVp = page.getViewport({ scale: cssScale * dpr });
    const pdfCanvas = $('pdfRenderCanvas');
    const overlayCanvas = $('overlayPreviewCanvas');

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

    renderOverlayPreview();
  }

  function getActivePreviewGuest() {
    if (state.guests.length === 0) {
      return { guest: SAMPLE_GUEST, index: -1, total: 0 };
    }
    const idx = Math.max(0, Math.min(state.previewGuestIndex, state.guests.length - 1));
    state.previewGuestIndex = idx;
    return { guest: state.guests[idx], index: idx, total: state.guests.length };
  }

  function buildFullMainText(guest) {
    const p = (state.style.prefix || '').trim();
    const s = (state.style.suffix || '').trim();
    const n = (guest.name || '').trim();
    return [p, n, s].filter(Boolean).join(' ');
  }

  function renderOverlayPreview() {
    const overlayCanvas = $('overlayPreviewCanvas');
    const ctx = overlayCanvas.getContext('2d');
    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    const dims = state.pageDimensions[state.activePageIndex];
    if (!dims) return;

    const { guest, index, total } = getActivePreviewGuest();
    $('previewGuestLabel').textContent =
      total > 0 ? `#${index + 1} of ${total}: ${guest.name}` : `Sample Preview: ${guest.name}`;

    const slotCfg = getSlotConfig(state.activePageIndex);
    const scaleX = overlayCanvas.width / dims.width;
    const scaleY = overlayCanvas.height / dims.height;

    ctx.save();
    ctx.scale(scaleX, scaleY);

    const x1Pt = (Number(slotCfg.xPct) / 100) * dims.width;
    const y1Pt = (Number(slotCfg.yPct) / 100) * dims.height;
    const maxW1Pt = (Number(slotCfg.maxWidthPct) / 100) * dims.width;

    ctx.save();
    ctx.strokeStyle = slotCfg.enabled ? 'rgba(123, 30, 30, 0.45)' : 'rgba(120, 120, 120, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(x1Pt, y1Pt - 16, maxW1Pt, 22);
    ctx.restore();

    if (slotCfg.enabled) {
      const mainText = buildFullMainText(guest);
      const layout = E.computeTextLayout(ctx, dims.width, dims.height, slotCfg, mainText, guest.line2, state.style);
      E.drawLayoutLines(ctx, layout, state.style);
    } else {
      ctx.font = '600 11px sans-serif';
      ctx.fillStyle = 'rgba(100, 100, 100, 0.7)';
      ctx.fillText('(Name disabled on this page)', x1Pt + 4, y1Pt - 3);
    }

    ctx.restore();
  }

  async function buildPersonalizedPdfBytes(guest) {
    const pdfDoc = await window.PDFLib.PDFDocument.load(state.basePdfBytes);
    const pages = pdfDoc.getPages();
    const mainText = buildFullMainText(guest);

    for (let i = 0; i < pages.length; i++) {
      const cfg = getSlotConfig(i);
      if (!cfg.enabled) continue;

      const page = pages[i];
      const { width, height } = page.getSize();
      const overlay = await E.renderSlotToPngBytes(width, height, cfg, mainText, guest.line2, state.style);
      const pngImage = await pdfDoc.embedPng(overlay.pngBytes);
      page.drawImage(pngImage, {
        x: overlay.xPt,
        y: overlay.yPdfPt,
        width: overlay.widthPt,
        height: overlay.heightPt
      });
    }

    return await pdfDoc.save();
  }

  function createGuestId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function addGuest(name, line2 = '') {
    const cleanName = (name || '').trim();
    if (!cleanName) return false;
    state.guests.push({
      id: createGuestId(),
      name: cleanName,
      line2: (line2 || '').trim()
    });
    return true;
  }

  function renderGuestTable() {
    const tbody = $('guestTableBody');
    const q = (state.searchQuery || '').trim().toLowerCase();
    const filtered = state.guests
      .map((g, idx) => ({ g, idx }))
      .filter(({ g }) => !q || g.name.toLowerCase().includes(q) || (g.line2 || '').toLowerCase().includes(q));

    $('guestCountBadge').textContent = `${state.guests.length} Guest${state.guests.length === 1 ? '' : 's'}`;
    $('btnGenerateAll').textContent = `Generate All Invitations (${state.guests.length})`;

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr class="empty-row"><td colspan="4">${
        state.guests.length === 0
          ? 'No guests added yet. Upload a sheet or add names manually above.'
          : 'No guests match your search.'
      }</td></tr>`;
      renderOverlayPreview();
      return;
    }

    tbody.innerHTML = '';
    const frag = document.createDocumentFragment();

    filtered.forEach(({ g, idx }) => {
      const tr = document.createElement('tr');
      if (idx === state.previewGuestIndex) tr.className = 'active-preview';

      const tdNum = document.createElement('td');
      tdNum.className = 'col-num';
      tdNum.textContent = String(idx + 1);

      const tdName = document.createElement('td');
      const inpName = document.createElement('input');
      inpName.type = 'text';
      inpName.className = 'cell-input';
      inpName.value = g.name;
      inpName.addEventListener('input', () => {
        g.name = inpName.value;
        saveStateToStorage();
        if (state.previewGuestIndex === idx) renderOverlayPreview();
      });
      tdName.appendChild(inpName);

      const tdLine2 = document.createElement('td');
      const inpLine2 = document.createElement('input');
      inpLine2.type = 'text';
      inpLine2.className = 'cell-input';
      inpLine2.value = g.line2 || '';
      inpLine2.placeholder = '-';
      inpLine2.addEventListener('input', () => {
        g.line2 = inpLine2.value;
        saveStateToStorage();
        if (state.previewGuestIndex === idx) renderOverlayPreview();
      });
      tdLine2.appendChild(inpLine2);

      const tdAct = document.createElement('td');
      tdAct.className = 'col-act';

      const btnPrev = document.createElement('button');
      btnPrev.type = 'button';
      btnPrev.className = 'btn btn-ghost btn-xs';
      btnPrev.textContent = 'Preview';
      btnPrev.addEventListener('click', () => {
        state.previewGuestIndex = idx;
        renderGuestTable();
        renderOverlayPreview();
      });

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn btn-ghost-danger btn-xs';
      btnDel.textContent = '×';
      btnDel.title = 'Delete guest';
      btnDel.addEventListener('click', () => {
        state.guests.splice(idx, 1);
        if (state.previewGuestIndex >= state.guests.length) {
          state.previewGuestIndex = Math.max(0, state.guests.length - 1);
        }
        saveStateToStorage();
        renderGuestTable();
        renderOverlayPreview();
      });

      tdAct.append(btnPrev, btnDel);
      tr.append(tdNum, tdName, tdLine2, tdAct);
      frag.appendChild(tr);
    });

    tbody.appendChild(frag);
    renderOverlayPreview();
  }

  async function handleSheetFile(file) {
    if (!file) return;
    if (!window.XLSX) {
      E.showToast('Excel parser library is still loading. Try again in a moment.', 'error');
      return;
    }

    try {
      const ext = file.name.split('.').pop().toLowerCase();
      let workbook;
      if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
        const text = await file.text();
        workbook = window.XLSX.read(text, { type: 'string' });
      } else {
        const buf = await file.arrayBuffer();
        workbook = window.XLSX.read(buf, { type: 'array' });
      }

      const firstSheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[firstSheetName];
      const rows = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

      const nonEmpty = rows.filter((r) => Array.isArray(r) && r.some((cell) => String(cell).trim() !== ''));
      if (nonEmpty.length === 0) {
        E.showToast('The uploaded sheet is empty.', 'error');
        return;
      }

      state.sheetRows = nonEmpty;
      state.sheetFileName = file.name;
      populateSheetColumnMapper();
    } catch (err) {
      E.showToast('Could not read sheet: ' + err.message, 'error');
    }
  }

  function populateSheetColumnMapper() {
    const mapper = $('sheetMapper');
    mapper.classList.remove('hidden');
    $('sheetFileName').textContent = state.sheetFileName;

    const firstRow = state.sheetRows[0] || [];
    const maxCols = state.sheetRows.reduce((m, r) => Math.max(m, r.length), 0);
    const hasHeader = $('chkSheetHasHeader').checked;
    const dataCount = hasHeader ? Math.max(0, state.sheetRows.length - 1) : state.sheetRows.length;
    $('sheetRowCount').textContent = `${dataCount} rows detected`;

    const selName = $('selectNameCol');
    const selLine2 = $('selectLine2Col');
    selName.innerHTML = '';
    selLine2.innerHTML = '<option value="-1">-- None --</option>';

    let guessedNameCol = 0;
    let guessedLine2Col = -1;

    for (let c = 0; c < maxCols; c++) {
      const headerVal = String(firstRow[c] || `Column ${c + 1}`).trim();
      const label = hasHeader ? `${headerVal} (Col ${c + 1})` : `Column ${c + 1} (${headerVal.slice(0, 20)})`;

      const o1 = document.createElement('option');
      o1.value = String(c);
      o1.textContent = label;
      selName.appendChild(o1);

      const o2 = document.createElement('option');
      o2.value = String(c);
      o2.textContent = label;
      selLine2.appendChild(o2);

      const lower = headerVal.toLowerCase();
      if (lower.includes('name') || lower.includes('નામ') || lower.includes('guest')) {
        guessedNameCol = c;
      } else if (
        guessedLine2Col === -1 &&
        (lower.includes('city') ||
          lower.includes('village') ||
          lower.includes('ગામ') ||
          lower.includes('line2') ||
          lower.includes('note') ||
          lower.includes('address'))
      ) {
        guessedLine2Col = c;
      }
    }

    if (guessedLine2Col === -1 && maxCols >= 2 && guessedNameCol === 0) {
      guessedLine2Col = 1;
    }

    selName.value = String(guessedNameCol);
    selLine2.value = String(guessedLine2Col);
  }

  function importMappedSheet(replaceExisting) {
    if (!state.sheetRows || state.sheetRows.length === 0) return;
    const hasHeader = $('chkSheetHasHeader').checked;
    const nameCol = parseInt($('selectNameCol').value, 10);
    const line2Col = parseInt($('selectLine2Col').value, 10);

    const startIdx = hasHeader ? 1 : 0;
    const imported = [];
    for (let i = startIdx; i < state.sheetRows.length; i++) {
      const row = state.sheetRows[i];
      const nameVal = String(row[nameCol] ?? '').trim();
      if (!nameVal) continue;
      const line2Val = line2Col >= 0 ? String(row[line2Col] ?? '').trim() : '';
      imported.push({ id: createGuestId(), name: nameVal, line2: line2Val });
    }

    if (imported.length === 0) {
      E.showToast('No non-empty names found in the selected column.', 'error');
      return;
    }

    if (replaceExisting) {
      state.guests = imported;
      state.previewGuestIndex = 0;
    } else {
      state.guests.push(...imported);
    }

    saveStateToStorage();
    renderGuestTable();
    E.showToast(`Imported ${imported.length} Gujarati guest names!`, 'success');
  }

  function buildOutputFileName(guest, indexZeroBased, usedNamesMap = null) {
    const rawName = (guest.name || 'Guest').trim().replace(/[\\/:*?"<>|]/g, '_');
    let base = state.style.fileNaming === 'numbered'
      ? `${String(indexZeroBased + 1).padStart(3, '0')} - ${rawName}`
      : rawName;

    if (usedNamesMap) {
      const key = base.toLowerCase();
      const count = usedNamesMap.get(key) || 0;
      usedNamesMap.set(key, count + 1);
      if (count > 0) {
        base = `${base} (${count + 1})`;
      }
    }
    return `${base}.pdf`;
  }

  async function savePdfViaServer(pdfBytes, fileName) {
    const res = await fetch('/api/save', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/pdf',
        'X-Filename-B64': E.encodeB64Utf8(fileName),
        'X-Subfolder-B64': E.encodeB64Utf8(state.style.subfolder || '')
      },
      body: pdfBytes
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(errText || 'Server save failed');
    }
    return await res.json();
  }

  async function generateSingleTest() {
    if (!state.basePdfBytes) {
      E.showToast('Please select or upload an invitation PDF first.', 'error');
      return;
    }
    const hasAnyEnabled = Array.from({ length: state.numPages }, (_, i) => getSlotConfig(i).enabled).some(Boolean);
    if (!hasAnyEnabled) {
      E.showToast('Enable "Write name on this page" on at least one page.', 'error');
      return;
    }

    await document.fonts.ready;
    const { guest, index } = getActivePreviewGuest();
    const btn = $('btnTestSingle');
    btn.disabled = true;
    btn.textContent = 'Generating Test PDF...';

    try {
      const bytes = await buildPersonalizedPdfBytes(guest);
      const fileName = 'TEST_' + buildOutputFileName(guest, Math.max(0, index));
      if (state.serverMode) {
        const res = await savePdfViaServer(bytes, fileName);
        E.showToast(`Saved test PDF: ${res.fileName}`, 'success');
      } else {
        E.triggerBrowserDownload(new Blob([bytes], { type: 'application/pdf' }), fileName);
        E.showToast(`Downloaded ${fileName}`, 'success');
      }
    } catch (err) {
      E.showToast('Error generating test PDF: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Test Current Preview PDF';
    }
  }

  async function generateAllInvitations() {
    if (state.isGenerating) return;
    if (!state.basePdfBytes) {
      E.showToast('Please select or upload an invitation PDF first.', 'error');
      return;
    }
    if (state.guests.length === 0) {
      E.showToast('Please add at least one guest name first.', 'error');
      return;
    }
    const hasAnyEnabled = Array.from({ length: state.numPages }, (_, i) => getSlotConfig(i).enabled).some(Boolean);
    if (!hasAnyEnabled) {
      E.showToast('Enable "Write name on this page" on at least one page.', 'error');
      return;
    }

    let dirHandle = null;
    let useZipFallback = false;
    if (!state.serverMode) {
      if (window.showDirectoryPicker) {
        try {
          dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
        } catch (err) {
          if (err.name === 'AbortError') return;
          useZipFallback = true;
        }
      } else {
        useZipFallback = true;
      }
    }

    await document.fonts.ready;

    state.isGenerating = true;
    state.cancelRequested = false;
    $('progressArea').classList.remove('hidden');
    $('btnCancelGenerate').classList.remove('hidden');
    $('btnGenerateAll').disabled = true;
    $('btnTestSingle').disabled = true;

    const total = state.guests.length;
    const zip = useZipFallback ? new window.JSZip() : null;
    const usedNamesMap = new Map();
    let completed = 0;

    try {
      for (let i = 0; i < total; i++) {
        if (state.cancelRequested) {
          E.showToast(`Cancelled after ${completed} invitations.`, 'info');
          break;
        }

        const guest = state.guests[i];
        const fileName = buildOutputFileName(guest, i, usedNamesMap);
        $('progressLabel').textContent = `Generating: ${guest.name}`;
        $('progressCount').textContent = `${i + 1} / ${total}`;
        $('progressBar').style.width = `${Math.round(((i + 0.3) / total) * 100)}%`;

        const pdfBytes = await buildPersonalizedPdfBytes(guest);

        if (state.serverMode) {
          await savePdfViaServer(pdfBytes, fileName);
        } else if (dirHandle) {
          const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
          const writable = await fileHandle.createWritable();
          await writable.write(pdfBytes);
          await writable.close();
        } else if (zip) {
          zip.file(fileName, pdfBytes);
        }

        completed++;
        $('progressBar').style.width = `${Math.round((completed / total) * 100)}%`;
        await new Promise((r) => setTimeout(r, 0));
      }

      if (!state.cancelRequested) {
        if (zip) {
          $('progressLabel').textContent = 'Packaging ZIP archive...';
          const zipBlob = await zip.generateAsync({ type: 'blob' });
          E.triggerBrowserDownload(zipBlob, 'Riddhi_Weds_Darshan_Invitations.zip');
        }
        $('progressLabel').textContent = `Completed ${completed} invitations!`;
        E.showToast(`Successfully generated ${completed} personalized PDF invitations!`, 'success');
      }
    } catch (err) {
      E.showToast('Generation error: ' + err.message, 'error');
      console.error(err);
    } finally {
      state.isGenerating = false;
      $('btnCancelGenerate').classList.add('hidden');
      $('btnGenerateAll').disabled = false;
      $('btnTestSingle').disabled = false;
    }
  }

  function bindEvents() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
        btn.classList.add('active');
        $('tab-' + btn.dataset.tab).classList.add('active');
      });
    });

    $('manualAddForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('inputGuestName').value;
      const line2 = $('inputGuestLine2').value;
      if (addGuest(name, line2)) {
        $('inputGuestName').value = '';
        $('inputGuestLine2').value = '';
        $('inputGuestName').focus();
        state.previewGuestIndex = state.guests.length - 1;
        saveStateToStorage();
        renderGuestTable();
      }
    });

    $('btnBrowseSheet').addEventListener('click', () => $('sheetFileInput').click());
    $('sheetFileInput').addEventListener('change', (e) => {
      if (e.target.files[0]) handleSheetFile(e.target.files[0]);
      e.target.value = '';
    });

    const dz = $('sheetDropZone');
    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      dz.classList.add('dragover');
    });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      if (e.dataTransfer.files[0]) handleSheetFile(e.dataTransfer.files[0]);
    });

    $('chkSheetHasHeader').addEventListener('change', () => {
      if (state.sheetRows.length > 0) populateSheetColumnMapper();
    });
    $('btnImportAppend').addEventListener('click', () => importMappedSheet(false));
    $('btnImportReplace').addEventListener('click', () => importMappedSheet(true));

    $('btnBulkAdd').addEventListener('click', () => {
      const raw = $('pasteTextarea').value;
      const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      let added = 0;
      for (const ln of lines) {
        const parts = ln.includes('|') ? ln.split('|') : ln.includes('\t') ? ln.split('\t') : [ln];
        if (addGuest(parts[0], parts[1] || '')) added++;
      }
      if (added > 0) {
        $('pasteTextarea').value = '';
        saveStateToStorage();
        renderGuestTable();
        E.showToast(`Added ${added} guests from pasted list.`, 'success');
      }
    });

    $('guestSearch').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderGuestTable();
    });

    $('btnDeduplicate').addEventListener('click', () => {
      const seen = new Set();
      const before = state.guests.length;
      state.guests = state.guests.filter((g) => {
        const key = g.name.trim() + '||' + (g.line2 || '').trim();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const removed = before - state.guests.length;
      state.previewGuestIndex = 0;
      saveStateToStorage();
      renderGuestTable();
      E.showToast(removed > 0 ? `Removed ${removed} duplicate entries.` : 'No duplicates found.');
    });

    $('btnClearGuests').addEventListener('click', () => {
      if (state.guests.length === 0) return;
      if (confirm(`Clear all ${state.guests.length} guests from the list?`)) {
        state.guests = [];
        state.previewGuestIndex = 0;
        saveStateToStorage();
        renderGuestTable();
      }
    });

    $('pdfTemplateSelect').addEventListener('change', async (e) => {
      const val = e.target.value;
      if (!val) return;
      if (state.serverMode) {
        await loadServerPdf(val);
      } else {
        const entry = state.availablePdfs.find((p) => p.name === val);
        if (entry) await loadStaticPdf(entry);
      }
    });

    $('customPdfInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      await E.saveCustomPdfToDb(file.name, bytes);
      await loadPdfBytes(bytes, file.name);
      E.showToast(`Loaded ${file.name}`, 'success');
      e.target.value = '';
    });

    $('btnPrevGuest').addEventListener('click', () => {
      if (state.guests.length === 0) return;
      state.previewGuestIndex = (state.previewGuestIndex - 1 + state.guests.length) % state.guests.length;
      renderGuestTable();
    });

    $('btnNextGuest').addEventListener('click', () => {
      if (state.guests.length === 0) return;
      state.previewGuestIndex = (state.previewGuestIndex + 1) % state.guests.length;
      renderGuestTable();
    });

    $('chkPageEnabled').addEventListener('change', (e) => {
      getSlotConfig().enabled = e.target.checked;
      saveStateToStorage();
      renderPageTabs();
      renderOverlayPreview();
    });

    const bindSlotNum = (id, key) => {
      $(id).addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        if (!isNaN(v)) {
          getSlotConfig()[key] = v;
          saveStateToStorage();
          renderOverlayPreview();
        }
      });
    };
    bindSlotNum('ctrlXPct', 'xPct');
    bindSlotNum('ctrlYPct', 'yPct');
    bindSlotNum('ctrlMaxWidthPct', 'maxWidthPct');
    bindSlotNum('ctrlLine2XPct', 'line2XPct');
    bindSlotNum('ctrlLineGapPct', 'lineGapPct');
    bindSlotNum('ctrlFontSize', 'fontSizePt');

    $('ctrlOverflowMode').addEventListener('change', (e) => {
      getSlotConfig().overflowMode = e.target.value;
      saveStateToStorage();
      renderOverlayPreview();
    });

    $('chkIncludeLine2OnPage').addEventListener('change', (e) => {
      getSlotConfig().includeLine2 = e.target.checked;
      saveStateToStorage();
      renderOverlayPreview();
    });

    $('ctrlAlign').addEventListener('change', (e) => {
      getSlotConfig().align = e.target.value;
      saveStateToStorage();
      renderOverlayPreview();
    });

    $('btnResetPreset').addEventListener('click', () => {
      const pdfKey = state.currentPdfName || '__custom__';
      state.pageConfigs[pdfKey][state.activePageIndex] = E.getPresetForPdf(
        pdfKey,
        state.activePageIndex,
        state.numPages
      );
      saveStateToStorage();
      renderPageTabs();
      renderOverlayPreview();
      E.showToast('Position reset to default preset.');
    });

    const stage = $('canvasStage');
    stage.style.touchAction = 'none';
    let dragging = false;
    let dragStartPt = { x: 0, y: 0 };
    let dragStartCfg = { xPct: 0, yPct: 0, line2XPct: 0 };

    function startDrag(clientX, clientY) {
      if (!state.pdfJsDoc) return false;
      const cfg = getSlotConfig();
      if (!cfg.enabled) return false;
      dragging = true;
      dragStartPt = { x: clientX, y: clientY };
      dragStartCfg = {
        xPct: Number(cfg.xPct),
        yPct: Number(cfg.yPct),
        line2XPct: Number(cfg.line2XPct ?? cfg.xPct)
      };
      return true;
    }

    function moveDrag(clientX, clientY) {
      if (!dragging) return;
      const rect = $('pdfRenderCanvas').getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxPct = ((clientX - dragStartPt.x) / rect.width) * 100;
      const dyPct = ((clientY - dragStartPt.y) / rect.height) * 100;

      const cfg = getSlotConfig();
      cfg.xPct = Math.max(0, Math.min(95, +(dragStartCfg.xPct + dxPct).toFixed(2)));
      cfg.yPct = Math.max(2, Math.min(98, +(dragStartCfg.yPct + dyPct).toFixed(2)));
      cfg.line2XPct = Math.max(0, Math.min(95, +(dragStartCfg.line2XPct + dxPct).toFixed(2)));

      syncPageControls();
      renderOverlayPreview();
    }

    function endDrag() {
      if (dragging) {
        dragging = false;
        saveStateToStorage();
      }
    }

    stage.addEventListener('mousedown', (e) => {
      if (startDrag(e.clientX, e.clientY)) e.preventDefault();
    });
    window.addEventListener('mousemove', (e) => moveDrag(e.clientX, e.clientY));
    window.addEventListener('mouseup', endDrag);

    stage.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 1 && startDrag(e.touches[0].clientX, e.touches[0].clientY)) {
          e.preventDefault();
        }
      },
      { passive: false }
    );
    window.addEventListener(
      'touchmove',
      (e) => {
        if (dragging && e.touches.length === 1) {
          e.preventDefault();
          moveDrag(e.touches[0].clientX, e.touches[0].clientY);
        }
      },
      { passive: false }
    );
    window.addEventListener('touchend', endDrag);

    let resizeTimer = null;
    let lastWinW = window.innerWidth;
    window.addEventListener('resize', () => {
      if (Math.abs(window.innerWidth - lastWinW) < 12) return;
      lastWinW = window.innerWidth;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        renderActivePdfPage();
      }, 220);
    });

    $('ctrlFontFamily').addEventListener('change', (e) => {
      state.style.fontFamily = e.target.value;
      saveStateToStorage();
      document.fonts.ready.then(() => renderOverlayPreview());
    });
    $('ctrlFontWeight').addEventListener('change', (e) => {
      state.style.fontWeight = e.target.value;
      saveStateToStorage();
      renderOverlayPreview();
    });
    $('ctrlColor').addEventListener('input', (e) => {
      state.style.color = e.target.value;
      syncStyleInputs();
      saveStateToStorage();
      renderOverlayPreview();
    });
    document.querySelectorAll('.swatch').forEach((sw) => {
      sw.addEventListener('click', () => {
        state.style.color = sw.dataset.color;
        syncStyleInputs();
        saveStateToStorage();
        renderOverlayPreview();
      });
    });

    $('ctrlPrefix').addEventListener('input', (e) => {
      state.style.prefix = e.target.value;
      saveStateToStorage();
      renderOverlayPreview();
    });
    $('ctrlSuffix').addEventListener('input', (e) => {
      state.style.suffix = e.target.value;
      saveStateToStorage();
      renderOverlayPreview();
    });
    $('ctrlFileNaming').addEventListener('change', (e) => {
      state.style.fileNaming = e.target.value;
      saveStateToStorage();
    });
    $('ctrlSubfolder').addEventListener('input', (e) => {
      state.style.subfolder = e.target.value;
      saveStateToStorage();
    });

    $('btnDownloadSample').addEventListener('click', () => {
      const csv =
        '\uFEFFName,Line2\n' +
        'શ્રી રમેશભાઈ મગનભાઈ પટેલ,"સહપરિવાર, રાજકોટ"\n' +
        'શ્રી સુરેશભાઈ કાનજીભાઈ પરમાર,"સહપરિવાર, કેશોદ"\n' +
        'અ.સૌ. ભાવનાબેન જગદીશભાઈ ગોહેલ,અમદાવાદ\n';
      E.triggerBrowserDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'Sample_Guest_List.csv');
    });

    $('btnOpenOutput').addEventListener('click', async () => {
      try {
        await fetch('/api/open-output', {
          method: 'POST',
          headers: { 'X-Subfolder-B64': E.encodeB64Utf8(state.style.subfolder || '') }
        });
      } catch {
        E.showToast('Could not open output folder.', 'error');
      }
    });

    $('btnTestSingle').addEventListener('click', generateSingleTest);
    $('btnGenerateAll').addEventListener('click', generateAllInvitations);
    $('btnCancelGenerate').addEventListener('click', () => {
      state.cancelRequested = true;
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
