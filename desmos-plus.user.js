// ==UserScript==
// @name         Desmos+ State Manager
// @namespace    https://www.desmos.com/
// @version      2.0.0
// @description  Save, load, and manage named calculator states with persistent settings
// @author       Patrick van Batenburg
// @match        https://www.desmos.com/scientific*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // ─── Constants ───────────────────────────────────────────────────────────────
  const LS_STATES   = 'desmos-plus-states';
  const LS_SETTINGS = 'desmos-plus-settings';
  const LS_ACTIVE   = 'desmos-plus-active';
  const LS_PANEL    = 'desmos-plus-panel-open';
  const LS_CONFIRM  = 'desmos-plus-confirm-load';

  // ─── Helpers ─────────────────────────────────────────────────────────────────
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw !== null ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      alert('Storage full — could not save data. Try deleting some states.');
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function waitForCalc(cb) {
    const start = Date.now();
    const timer = setInterval(function () {
      if (window.Calc && typeof window.Calc.getState === 'function') {
        clearInterval(timer);
        cb();
      } else if (Date.now() - start > 15000) {
        clearInterval(timer);
        console.warn('[Desmos+] Timed out waiting for Calc');
      }
    }, 200);
  }

  // ─── Settings ────────────────────────────────────────────────────────────────
  function getSettings() {
    return loadJSON(LS_SETTINGS, {
      invertedColors: false,
      fontSize: 16,
      degreeMode: true
    });
  }

  function applySettings(settings) {
    saveJSON(LS_SETTINGS, settings);
    window.Calc.updateSettings({
      invertedColors: settings.invertedColors,
      fontSize: settings.fontSize,
      degreeMode: settings.degreeMode
    });
  }

  function pushSettingsToCalc(settings) {
    window.Calc.updateSettings({
      invertedColors: settings.invertedColors,
      fontSize: settings.fontSize,
      degreeMode: settings.degreeMode
    });
  }

  // ─── State Storage ───────────────────────────────────────────────────────────
  function getStates() {
    return loadJSON(LS_STATES, []);
  }

  function saveStates(states) {
    saveJSON(LS_STATES, states);
  }

  function getActiveId() {
    return localStorage.getItem(LS_ACTIVE) || null;
  }

  function setActiveId(id) {
    if (id === null) {
      localStorage.removeItem(LS_ACTIVE);
    } else {
      localStorage.setItem(LS_ACTIVE, id);
    }
  }

  // ─── Change Detection State ──────────────────────────────────────────────────
  let activeSnapshot = null;
  let changeTimer    = null;

  function takeSnapshot() {
    activeSnapshot = JSON.stringify(window.Calc.getState());
  }

  function isModified() {
    if (activeSnapshot === null) return false;
    return JSON.stringify(window.Calc.getState()) !== activeSnapshot;
  }

  // ─── Panel State ─────────────────────────────────────────────────────────────
  let panelOpen = localStorage.getItem(LS_PANEL) !== 'false'; // default open

  function isConfirmEnabled() {
    return localStorage.getItem(LS_CONFIRM) !== 'false'; // default on
  }

  // ─── Styles ──────────────────────────────────────────────────────────────────
  function injectStyles() {
    const style = document.createElement('style');
    style.id = 'desmos-plus-styles';
    style.textContent = `
      /* ── Panel Container ────────────────────────────────────────────── */
      #desmos-plus-panel {
        position: fixed;
        top: 0;
        right: 0;
        bottom: 0;
        width: 260px;
        z-index: 9999;
        display: flex;
        flex-direction: column;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 13px;
        transition: transform 0.25s ease;
        transform: translateX(0);
      }

      #desmos-plus-panel.collapsed {
        transform: translateX(260px);
      }

      /* Push the Desmos calculator left when panel is open */
      body.desmos-plus-open .dcg-calculator-api-container,
      body.desmos-plus-open #main {
        margin-right: 260px !important;
        transition: margin-right 0.25s ease;
      }

      body:not(.desmos-plus-open) .dcg-calculator-api-container,
      body:not(.desmos-plus-open) #main {
        transition: margin-right 0.25s ease;
      }

      /* ── Toggle Tab ─────────────────────────────────────────────────── */
      #desmos-plus-tab {
        position: absolute;
        left: -28px;
        top: 50%;
        transform: translateY(-50%);
        width: 28px;
        height: 72px;
        display: flex;
        align-items: center;
        justify-content: center;
        writing-mode: vertical-rl;
        text-orientation: mixed;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.5px;
        cursor: pointer;
        border-radius: 6px 0 0 6px;
        user-select: none;
        transition: background 0.15s;
      }

      /* ── Panel Body ─────────────────────────────────────────────────── */
      #desmos-plus-body {
        flex: 1;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
      }

      /* ── Panel Header ───────────────────────────────────────────────── */
      #desmos-plus-header {
        padding: 12px 14px;
        font-size: 14px;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-shrink: 0;
      }

      #desmos-plus-header .dp-close {
        cursor: pointer;
        font-size: 18px;
        line-height: 1;
        opacity: 0.4;
        transition: opacity 0.15s;
      }
      #desmos-plus-header .dp-close:hover { opacity: 1; }

      /* ── Default / Dark Theme ───────────────────────────────────────── */
      #desmos-plus-panel {
        --dp-bg:           #1e1e2e;
        --dp-fg:           #e0e0e0;
        --dp-border:       #3a3a4a;
        --dp-row-bg:       #2a2a3e;
        --dp-row-hover:    #333350;
        --dp-active-bg:    #1a3050;
        --dp-active-border:#4a90d9;
        --dp-muted:        #888;
        --dp-btn-bg:       #333350;
        --dp-btn-hover:    #3d3d5a;
        --dp-seg-bg:       #333350;
        --dp-seg-active:   #4a90d9;
        --dp-tab-bg:       #2f72dc;
        --dp-tab-fg:       #fff;
      }

      /* ── Light Theme ────────────────────────────────────────────────── */
      body:not(.dcg-reverse-contrast) #desmos-plus-panel {
        --dp-bg:           #f8f8fa;
        --dp-fg:           #1a1a1a;
        --dp-border:       #d4d4d8;
        --dp-row-bg:       #ededf0;
        --dp-row-hover:    #e0e0e6;
        --dp-active-bg:    #dce8f7;
        --dp-active-border:#1a73e8;
        --dp-muted:        #777;
        --dp-btn-bg:       #e4e4e8;
        --dp-btn-hover:    #d8d8de;
        --dp-seg-bg:       #e4e4e8;
        --dp-seg-active:   #1a73e8;
        --dp-tab-bg:       #2f72dc;
        --dp-tab-fg:       #fff;
      }

      #desmos-plus-panel {
        background: var(--dp-bg);
        color: var(--dp-fg);
        border-left: 1px solid var(--dp-border);
      }

      #desmos-plus-header {
        border-bottom: 1px solid var(--dp-border);
      }

      #desmos-plus-tab {
        background: var(--dp-tab-bg);
        color: var(--dp-tab-fg);
      }
      #desmos-plus-tab:hover {
        filter: brightness(1.15);
      }

      /* ── Section ────────────────────────────────────────────────────── */
      .dp-section {
        padding: 12px 14px;
      }

      .dp-section-title {
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--dp-muted);
        margin-bottom: 8px;
      }

      .dp-divider {
        height: 1px;
        background: var(--dp-border);
        margin: 0;
      }

      /* ── State List ─────────────────────────────────────────────────── */
      #dp-state-list {
        max-height: 40vh;
        overflow-y: auto;
        margin-bottom: 8px;
      }

      #dp-state-list::-webkit-scrollbar { width: 4px; }
      #dp-state-list::-webkit-scrollbar-thumb {
        background: var(--dp-border);
        border-radius: 2px;
      }

      .dp-empty-msg {
        color: var(--dp-muted);
        font-size: 12px;
        text-align: center;
        padding: 16px 0;
      }

      .dp-state-row {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 7px 8px;
        border-radius: 6px;
        background: var(--dp-row-bg);
        margin-bottom: 4px;
        cursor: pointer;
        border: 1px solid transparent;
        transition: background 0.12s, border-color 0.12s;
      }

      .dp-state-row:hover { background: var(--dp-row-hover); }

      .dp-state-row[draggable="true"] {
        cursor: grab;
      }
      .dp-state-row[draggable="true"]:active {
        cursor: grabbing;
      }
      .dp-state-row.dragging {
        opacity: 0.4;
      }
      .dp-state-row.drag-over-top {
        box-shadow: 0 -2px 0 0 var(--dp-active-border);
      }
      .dp-state-row.drag-over-bottom {
        box-shadow: 0 2px 0 0 var(--dp-active-border);
      }

      .dp-state-row.active {
        background: var(--dp-active-bg);
        border-color: var(--dp-active-border);
        cursor: default;
      }

      .dp-state-info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 1px;
      }

      .dp-state-name {
        font-weight: 600;
        font-size: 12px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .dp-state-meta {
        font-size: 10px;
        color: var(--dp-muted);
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .dp-modified-badge {
        display: inline-block;
        width: 6px;
        height: 6px;
        background: #f0a040;
        border-radius: 50%;
        margin-left: 4px;
      }

      .dp-active-label {
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--dp-active-border);
      }

      .dp-actions {
        display: flex;
        align-items: center;
        gap: 2px;
        flex-shrink: 0;
      }

      .dp-icon-btn {
        background: none;
        border: none;
        cursor: pointer;
        padding: 3px 4px;
        border-radius: 3px;
        color: var(--dp-fg);
        font-size: 13px;
        line-height: 1;
        transition: background 0.1s, opacity 0.1s;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .dp-icon-btn:hover { background: var(--dp-btn-hover); }

      .dp-icon-btn.dimmed {
        opacity: 0.2;
        cursor: default;
        pointer-events: none;
      }

      .dp-rename-input {
        flex: 1;
        font-size: 12px;
        font-family: inherit;
        padding: 2px 5px;
        border: 1px solid var(--dp-active-border);
        border-radius: 3px;
        background: var(--dp-bg);
        color: var(--dp-fg);
        outline: none;
        min-width: 0;
      }

      /* ── Buttons ────────────────────────────────────────────────────── */
      .dp-btn-row {
        display: flex;
        gap: 6px;
        margin-top: 4px;
      }

      .dp-btn {
        flex: 1;
        padding: 6px 8px;
        border: 1px solid var(--dp-border);
        border-radius: 5px;
        background: var(--dp-btn-bg);
        color: var(--dp-fg);
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
        transition: background 0.12s;
        text-align: center;
        font-weight: 500;
      }

      .dp-btn:hover { background: var(--dp-btn-hover); }

      .dp-btn.primary {
        background: var(--dp-seg-active);
        color: #fff;
        border-color: transparent;
        font-weight: 600;
      }

      .dp-btn.primary:hover { filter: brightness(1.1); }

      /* ── Inline Save Form ───────────────────────────────────────────── */
      .dp-save-form {
        display: flex;
        gap: 4px;
        align-items: center;
      }

      .dp-save-form input {
        flex: 1;
        min-width: 0;
        font-size: 12px;
        font-family: inherit;
        padding: 5px 8px;
        border: 1px solid var(--dp-active-border);
        border-radius: 5px;
        background: var(--dp-bg);
        color: var(--dp-fg);
        outline: none;
      }

      .dp-save-form button {
        padding: 5px 8px;
        border: none;
        border-radius: 5px;
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
        flex-shrink: 0;
      }

      .dp-save-form .dp-save-confirm {
        background: var(--dp-seg-active);
        color: #fff;
        font-weight: 600;
      }

      .dp-save-form .dp-save-cancel {
        background: var(--dp-btn-bg);
        color: var(--dp-fg);
      }

      /* ── Settings ───────────────────────────────────────────────────── */
      .dp-setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 5px 0;
        gap: 8px;
      }

      .dp-setting-label {
        font-size: 12px;
        font-weight: 500;
        flex-shrink: 0;
      }

      .dp-toggle {
        position: relative;
        width: 36px;
        height: 20px;
        background: var(--dp-seg-bg);
        border-radius: 10px;
        border: 1px solid var(--dp-border);
        cursor: pointer;
        transition: background 0.18s;
        flex-shrink: 0;
      }

      .dp-toggle::after {
        content: '';
        position: absolute;
        top: 2px;
        left: 2px;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: var(--dp-muted);
        transition: transform 0.18s, background 0.18s;
      }

      .dp-toggle.on {
        background: var(--dp-seg-active);
        border-color: var(--dp-seg-active);
      }

      .dp-toggle.on::after {
        transform: translateX(16px);
        background: #fff;
      }

      .dp-seg {
        display: flex;
        gap: 2px;
        background: var(--dp-seg-bg);
        border-radius: 5px;
        padding: 2px;
        border: 1px solid var(--dp-border);
      }

      .dp-seg-btn {
        padding: 3px 9px;
        border-radius: 4px;
        border: none;
        background: transparent;
        color: var(--dp-fg);
        font-size: 11px;
        font-weight: 500;
        font-family: inherit;
        cursor: pointer;
        transition: background 0.12s, color 0.12s;
        white-space: nowrap;
      }

      .dp-seg-btn.active {
        background: var(--dp-seg-active);
        color: #fff;
        font-weight: 700;
      }
    `;
    document.head.appendChild(style);
  }

  // ─── Panel Toggle ────────────────────────────────────────────────────────────
  function togglePanel() {
    panelOpen = !panelOpen;
    localStorage.setItem(LS_PANEL, panelOpen);
    applyPanelState();
    if (panelOpen) renderPanel();
  }

  function applyPanelState() {
    const panel = document.getElementById('desmos-plus-panel');
    if (!panel) return;
    panel.classList.toggle('collapsed', !panelOpen);
    document.body.classList.toggle('desmos-plus-open', panelOpen);
  }

  function renderPanel() {
    renderStateList();
    renderSettings();
    bindSaveButton();
    bindExportImport();
  }

  // ─── Inject Panel ────────────────────────────────────────────────────────────
  function injectPanel() {
    if (document.getElementById('desmos-plus-panel')) return;

    const panel = document.createElement('div');
    panel.id = 'desmos-plus-panel';
    if (!panelOpen) panel.classList.add('collapsed');

    // Toggle tab
    const tab = document.createElement('div');
    tab.id = 'desmos-plus-tab';
    tab.textContent = 'D+';
    tab.title = 'Toggle Desmos+ panel';
    tab.addEventListener('click', togglePanel);

    // Header
    const header = document.createElement('div');
    header.id = 'desmos-plus-header';
    header.innerHTML = `<span>Desmos+</span><span class="dp-close" title="Close panel">&laquo;</span>`;
    header.querySelector('.dp-close').addEventListener('click', togglePanel);

    // Body
    const body = document.createElement('div');
    body.id = 'desmos-plus-body';
    body.innerHTML = `
      <div class="dp-section" id="dp-states-section">
        <div class="dp-section-title">Saved States</div>
        <div id="dp-state-list"></div>
        <div class="dp-btn-row">
          <button class="dp-btn primary" id="dp-save-btn">+ Save Current State</button>
        </div>
        <div class="dp-btn-row" style="margin-top:6px;">
          <button class="dp-btn" id="dp-export-btn">Export All</button>
          <button class="dp-btn" id="dp-import-btn">Import</button>
        </div>
      </div>
      <div class="dp-divider"></div>
      <div class="dp-section" id="dp-settings-section">
        <div class="dp-section-title">Persistent Settings</div>
        <div id="dp-settings-controls"></div>
      </div>
    `;

    panel.appendChild(tab);
    panel.appendChild(header);
    panel.appendChild(body);
    document.body.appendChild(panel);

    // Apply initial state
    if (panelOpen) {
      document.body.classList.add('desmos-plus-open');
    }

    // Render content
    renderPanel();
  }

  // ─── Settings Section UI ─────────────────────────────────────────────────────
  function renderSettings() {
    const container = document.getElementById('dp-settings-controls');
    if (!container) return;

    const settings = getSettings();
    container.innerHTML = '';

    // Confirm Actions
    const confirmRow = document.createElement('div');
    confirmRow.className = 'dp-setting-row';
    confirmRow.innerHTML = '<span class="dp-setting-label">Confirm Actions</span>';
    const confirmToggle = document.createElement('div');
    const confirmOn = isConfirmEnabled();
    confirmToggle.className = 'dp-toggle' + (confirmOn ? ' on' : '');
    confirmToggle.addEventListener('click', function () {
      const next = !isConfirmEnabled();
      localStorage.setItem(LS_CONFIRM, next);
      renderSettings();
    });
    confirmRow.appendChild(confirmToggle);
    container.appendChild(confirmRow);

    // Reverse Contrast
    const contrastRow = document.createElement('div');
    contrastRow.className = 'dp-setting-row';
    contrastRow.innerHTML = '<span class="dp-setting-label">Reverse Contrast</span>';
    const toggle = document.createElement('div');
    toggle.className = 'dp-toggle' + (settings.invertedColors ? ' on' : '');
    toggle.addEventListener('click', function () {
      const s = getSettings();
      s.invertedColors = !s.invertedColors;
      applySettings(s);
      renderSettings();
    });
    contrastRow.appendChild(toggle);
    container.appendChild(contrastRow);

    // Display Size
    const sizeRow = document.createElement('div');
    sizeRow.className = 'dp-setting-row';
    sizeRow.innerHTML = '<span class="dp-setting-label">Display Size</span>';
    const sizeSeg = document.createElement('div');
    sizeSeg.className = 'dp-seg';
    [{ label: 'Default', value: 16 }, { label: 'Large', value: 24 }].forEach(function (opt) {
      const b = document.createElement('button');
      b.className = 'dp-seg-btn' + (settings.fontSize === opt.value ? ' active' : '');
      b.textContent = opt.label;
      b.addEventListener('click', function () {
        const s = getSettings();
        s.fontSize = opt.value;
        applySettings(s);
        renderSettings();
      });
      sizeSeg.appendChild(b);
    });
    sizeRow.appendChild(sizeSeg);
    container.appendChild(sizeRow);

    // Angle Mode
    const angleRow = document.createElement('div');
    angleRow.className = 'dp-setting-row';
    angleRow.innerHTML = '<span class="dp-setting-label">Angle Mode</span>';
    const angleSeg = document.createElement('div');
    angleSeg.className = 'dp-seg';
    [{ label: 'Degree', value: true }, { label: 'Radian', value: false }].forEach(function (opt) {
      const b = document.createElement('button');
      b.className = 'dp-seg-btn' + (settings.degreeMode === opt.value ? ' active' : '');
      b.textContent = opt.label;
      b.addEventListener('click', function () {
        const s = getSettings();
        s.degreeMode = opt.value;
        applySettings(s);
        renderSettings();
      });
      angleSeg.appendChild(b);
    });
    angleRow.appendChild(angleSeg);
    container.appendChild(angleRow);
  }

  // ─── State List UI ───────────────────────────────────────────────────────────
  function renderStateList() {
    const list = document.getElementById('dp-state-list');
    if (!list) return;

    const states   = getStates();
    const activeId = getActiveId();
    const modified = isModified();

    list.innerHTML = '';

    if (states.length === 0) {
      const msg = document.createElement('div');
      msg.className = 'dp-empty-msg';
      msg.textContent = 'No saved states yet';
      list.appendChild(msg);
      return;
    }

    let dragSrcIndex = null;

    states.forEach(function (state, index) {
      const isActive = state.id === activeId;
      const row = document.createElement('div');
      row.className = 'dp-state-row' + (isActive ? ' active' : '');
      row.draggable = true;
      row.dataset.index = index;

      // ── Drag events ──
      row.addEventListener('dragstart', function (e) {
        dragSrcIndex = index;
        row.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', index);
      });

      row.addEventListener('dragend', function () {
        row.classList.remove('dragging');
        list.querySelectorAll('.dp-state-row').forEach(function (r) {
          r.classList.remove('drag-over-top', 'drag-over-bottom');
        });
      });

      row.addEventListener('dragover', function (e) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        var rect = row.getBoundingClientRect();
        var midY = rect.top + rect.height / 2;
        row.classList.remove('drag-over-top', 'drag-over-bottom');
        if (e.clientY < midY) {
          row.classList.add('drag-over-top');
        } else {
          row.classList.add('drag-over-bottom');
        }
      });

      row.addEventListener('dragleave', function () {
        row.classList.remove('drag-over-top', 'drag-over-bottom');
      });

      row.addEventListener('drop', function (e) {
        e.preventDefault();
        row.classList.remove('drag-over-top', 'drag-over-bottom');
        var fromIndex = dragSrcIndex;
        if (fromIndex === null || fromIndex === index) return;

        var rect = row.getBoundingClientRect();
        var midY = rect.top + rect.height / 2;
        var toIndex = e.clientY < midY ? index : index + 1;
        if (fromIndex < toIndex) toIndex--;
        if (fromIndex === toIndex) return;

        var reordered = getStates();
        var moved = reordered.splice(fromIndex, 1)[0];
        reordered.splice(toIndex, 0, moved);
        saveStates(reordered);
        renderStateList();
      });

      const savedDate = state.savedAt ? new Date(state.savedAt).toLocaleDateString() : '';

      let metaHtml = '<span>' + escapeHtml(savedDate) + '</span>';
      if (isActive) {
        metaHtml += '<span class="dp-active-label">Active</span>';
        if (modified) {
          metaHtml += '<span class="dp-modified-badge" title="Modified"></span>';
        }
      }

      row.innerHTML =
        '<div class="dp-state-info">' +
          '<div class="dp-state-name">' + escapeHtml(state.name) + '</div>' +
          '<div class="dp-state-meta">' + metaHtml + '</div>' +
        '</div>' +
        '<div class="dp-actions"></div>';

      const actions = row.querySelector('.dp-actions');

      if (isActive) {
        // Reload (dimmed if not modified)
        const reloadBtn = document.createElement('button');
        reloadBtn.className = 'dp-icon-btn' + (modified ? '' : ' dimmed');
        reloadBtn.title = 'Reload saved state';
        reloadBtn.textContent = '\u21A9';
        if (modified) {
          reloadBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            reloadActiveState(state);
          });
        }
        actions.appendChild(reloadBtn);

        // Update (dimmed if not modified)
        const updateBtn = document.createElement('button');
        updateBtn.className = 'dp-icon-btn' + (modified ? '' : ' dimmed');
        updateBtn.title = 'Overwrite with current state';
        updateBtn.textContent = '\uD83D\uDCBE';
        if (modified) {
          updateBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            updateState(state);
          });
        }
        actions.appendChild(updateBtn);
      }

      // Rename (always)
      const renameBtn = document.createElement('button');
      renameBtn.className = 'dp-icon-btn';
      renameBtn.title = 'Rename';
      renameBtn.textContent = '\u270E';
      renameBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        renameState(state, row);
      });
      actions.appendChild(renameBtn);

      // Delete
      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'dp-icon-btn';
      deleteBtn.title = 'Delete';
      deleteBtn.textContent = '\u2716';
      deleteBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        deleteState(state);
      });
      actions.appendChild(deleteBtn);

      // Click row to load (non-active only)
      if (!isActive) {
        row.addEventListener('click', function () {
          loadState(state);
        });
      }

      list.appendChild(row);
    });
  }

  // ─── Save Button ─────────────────────────────────────────────────────────────
  function bindSaveButton() {
    const btn = document.getElementById('dp-save-btn');
    if (!btn || btn.dataset.bound) return;
    btn.dataset.bound = '1';

    btn.addEventListener('click', function () {
      showSaveForm();
    });
  }

  function showSaveForm() {
    const btnRow = document.getElementById('dp-save-btn').parentElement;
    if (!btnRow) return;

    // Replace the button row with an inline form
    const form = document.createElement('div');
    form.className = 'dp-save-form';
    form.innerHTML =
      '<input type="text" placeholder="State name..." autofocus>' +
      '<button class="dp-save-confirm" title="Save">&#10003;</button>' +
      '<button class="dp-save-cancel" title="Cancel">&#10005;</button>';

    btnRow.replaceWith(form);

    const input = form.querySelector('input');
    const confirmBtn = form.querySelector('.dp-save-confirm');
    const cancelBtn = form.querySelector('.dp-save-cancel');

    input.focus();

    function doSave() {
      const name = input.value.trim();
      if (!name) return;

      const state = {
        id:      uuid(),
        name:    name,
        savedAt: new Date().toISOString(),
        data:    window.Calc.getState()
      };

      const states = getStates();
      states.push(state);
      saveStates(states);
      setActiveId(state.id);
      takeSnapshot();
      restoreSaveButton(form);
      renderStateList();
    }

    function doCancel() {
      restoreSaveButton(form);
    }

    confirmBtn.addEventListener('click', doSave);
    cancelBtn.addEventListener('click', doCancel);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); doSave(); }
      if (e.key === 'Escape') { e.preventDefault(); doCancel(); }
    });
  }

  function restoreSaveButton(form) {
    const btnRow = document.createElement('div');
    btnRow.className = 'dp-btn-row';
    btnRow.innerHTML = '<button class="dp-btn primary" id="dp-save-btn">+ Save Current State</button>';
    form.replaceWith(btnRow);
    // Re-bind since we recreated the button
    const btn = document.getElementById('dp-save-btn');
    btn.addEventListener('click', function () { showSaveForm(); });
  }

  // ─── Load State ──────────────────────────────────────────────────────────────
  function loadState(state) {
    if (isConfirmEnabled() && !confirm('Load "' + state.name + '"? Unsaved changes will be lost.')) return;
    window.Calc.setState(state.data);
    setActiveId(state.id);
    takeSnapshot();
    pushSettingsToCalc(getSettings());
    renderStateList();
  }

  // ─── Reload Active State ─────────────────────────────────────────────────────
  function reloadActiveState(state) {
    if (isConfirmEnabled() && !confirm('Reload "' + state.name + '"? Current changes will be lost.')) return;
    window.Calc.setState(state.data);
    takeSnapshot();
    pushSettingsToCalc(getSettings());
    renderStateList();
  }

  // ─── Rename State ────────────────────────────────────────────────────────────
  function renameState(state, row) {
    const nameDiv = row.querySelector('.dp-state-name');
    if (!nameDiv) return;

    const input = document.createElement('input');
    input.className = 'dp-rename-input';
    input.value = state.name;
    nameDiv.replaceWith(input);
    input.focus();
    input.select();

    let escaped = false;

    function onBlur() {
      if (escaped) { renderStateList(); return; }
      const trimmed = input.value.trim();
      if (trimmed && trimmed !== state.name) {
        const states = getStates();
        const target = states.find(function (s) { return s.id === state.id; });
        if (target) {
          target.name = trimmed;
          saveStates(states);
          state.name = trimmed;
        }
      }
      renderStateList();
    }

    input.addEventListener('blur', onBlur);

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        input.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        escaped = true;
        input.blur();
      }
    });
  }

  // ─── Update State ────────────────────────────────────────────────────────────
  function updateState(state) {
    if (isConfirmEnabled() && !confirm('Overwrite "' + state.name + '" with the current calculator state?')) return;

    const states = getStates();
    const target = states.find(function (s) { return s.id === state.id; });
    if (target) {
      target.data    = window.Calc.getState();
      target.savedAt = new Date().toISOString();
      saveStates(states);
      takeSnapshot();
    }
    renderStateList();
  }

  // ─── Delete State ────────────────────────────────────────────────────────────
  function deleteState(state) {
    if (isConfirmEnabled() && !confirm('Delete "' + state.name + '"? This cannot be undone.')) return;

    let states = getStates();
    states = states.filter(function (s) { return s.id !== state.id; });
    saveStates(states);

    if (getActiveId() === state.id) {
      setActiveId(null);
      activeSnapshot = null;
    }
    renderStateList();
  }

  // ─── Export / Import ─────────────────────────────────────────────────────────
  function exportAll() {
    const payload = {
      version:    1,
      exportedAt: new Date().toISOString(),
      states:     getStates(),
      settings:   getSettings()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = 'desmos-plus-backup.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function importData() {
    const input = document.createElement('input');
    input.type   = 'file';
    input.accept = '.json,application/json';

    input.addEventListener('change', function () {
      const file = input.files && input.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = function (e) {
        try {
          const payload = JSON.parse(e.target.result);
          if (!payload || typeof payload !== 'object') throw new Error('Invalid format');

          if (Array.isArray(payload.states)) {
            const existing = getStates();
            const existingMap = {};
            existing.forEach(function (s) { existingMap[s.id] = s; });
            payload.states.forEach(function (s) {
              if (s && typeof s === 'object' && s.id && s.name && s.data) {
                existingMap[s.id] = s;
              }
            });
            saveStates(Object.values(existingMap));
          }

          if (payload.settings && typeof payload.settings === 'object') {
            applySettings(payload.settings);
          }

          renderPanel();
          alert('Import successful!');
        } catch (err) {
          alert('Import failed: ' + err.message);
        }
      };
      reader.readAsText(file);
    });

    document.body.appendChild(input);
    input.click();
    document.body.removeChild(input);
  }

  function bindExportImport() {
    const exportBtn = document.getElementById('dp-export-btn');
    const importBtn = document.getElementById('dp-import-btn');

    if (exportBtn && !exportBtn.dataset.bound) {
      exportBtn.dataset.bound = '1';
      exportBtn.addEventListener('click', exportAll);
    }

    if (importBtn && !importBtn.dataset.bound) {
      importBtn.dataset.bound = '1';
      importBtn.addEventListener('click', importData);
    }
  }

  // ─── Change Detection ────────────────────────────────────────────────────────
  function startChangeDetection() {
    window.Calc.observeEvent('change', function () {
      if (changeTimer) clearTimeout(changeTimer);
      changeTimer = setTimeout(function () {
        if (panelOpen) {
          renderStateList();
        }
      }, 500);
    });
  }

  // ─── Boot ──────────────────────────────────────────────────────────────────
  waitForCalc(function () {
    // 1. Apply persisted settings
    applySettings(getSettings());

    // 2. Restore active state
    const activeId = getActiveId();
    if (activeId !== null) {
      const states = getStates();
      const active = states.find(function (s) { return s.id === activeId; });
      if (active) {
        window.Calc.setState(active.data);
        pushSettingsToCalc(getSettings());
      }
    }

    // 3. Take initial snapshot
    takeSnapshot();

    // 4. Inject styles and panel
    injectStyles();
    injectPanel();

    // 5. Start change detection
    startChangeDetection();
  });

})();
