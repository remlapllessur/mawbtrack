import { AIR_CARRIERS, FEEDBACK_EMAIL } from './data/carriers.js';
import { ULD_SPECS } from './data/airports.js';
import { parseSingleAwb, extractBulkAwbs, calculateChargeableWeight } from './data/awb-core.js';

const STORAGE_KEYS = {
  WATCHLIST: 'airtrack_watchlist_v1',
  THEME: 'airtrack_theme_v1',
  SECTIONS: 'airtrack_sections_v1',
};

const COLLAPSIBLE_SECTIONS = {
  calculator: { sectionId: 'calculator', toggleId: 'toggleCalcBtn', bodyId: 'calcCollapsibleBody' },
  airlines: { sectionId: 'airlines', toggleId: 'toggleAirlinesBtn', bodyId: 'airlinesCollapsibleBody' },
};

const STATUS_OPTIONS = ['Booked', 'In Transit', 'Arrived', 'Customs', 'Delivered'];

// Application state
const state = {
  mode: 'single',
  currentParsed: null,
  bulkExtracted: { valid: [], invalid: [], totalFound: 0 },
  watchlist: loadWatchlist(),
  wlFilter: 'ALL',
  wlSearch: '',
  sections: loadSectionStates(),
  calc: {
    divisor: 6000,
    unitSystem: 'metric',
    lines: [createEmptyCalcLine()],
  },
  dir: {
    region: 'ALL',
    deepLinkOnly: false,
    freighterOnly: false,
    sort: 'prefix',
    search: '',
  },
};

function loadSectionStates() {
  const defaults = { calculator: false, airlines: false };
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SECTIONS);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      calculator: Boolean(parsed?.calculator),
      airlines: Boolean(parsed?.airlines),
    };
  } catch {
    return defaults;
  }
}

function saveSectionStates() {
  try {
    localStorage.setItem(STORAGE_KEYS.SECTIONS, JSON.stringify(state.sections));
  } catch {
    // Ignore storage quota errors
  }
}

function createEmptyCalcLine() {
  return { pieces: '', length: '', width: '', height: '', weight: '' };
}

function loadWatchlist() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.WATCHLIST);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveWatchlist() {
  try {
    localStorage.setItem(STORAGE_KEYS.WATCHLIST, JSON.stringify(state.watchlist));
  } catch {
    // Ignore storage quota errors
  }
}

// ---------- Helpers ----------
const $ = (id) => document.getElementById(id);

let toastTimer = null;
function showToast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

async function copyText(text, label) {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    showToast(label ? `Copied ${label}: ${text}` : `Copied: ${text}`);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(label ? `Copied ${label}: ${text}` : `Copied: ${text}`);
      return true;
    } catch {
      return false;
    } finally {
      ta.remove();
    }
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveCarrier(prefix, overridePrefix) {
  const key = overridePrefix || prefix;
  if (key && AIR_CARRIERS[key]) {
    return { prefix: key, known: true, ...AIR_CARRIERS[key] };
  }
  return {
    prefix: key || '---',
    known: false,
    name: key ? `Unknown IATA Prefix (${key})` : 'Unknown Carrier',
    iata: '--',
    region: 'ALL',
    manualPaste: true,
    copyFormat: 'full',
    url: () => '',
    portal: '',
    hint: 'Prefix not in our airline directory — select the operating carrier from the dropdown or request this airline below.',
  };
}

function getCopyPayload(parsed, carrier) {
  if (!parsed || !parsed.serial) return '';
  return carrier.copyFormat === 'full' ? parsed.full : parsed.serial;
}

function getTrackUrl(parsed, carrier) {
  if (!parsed || !parsed.serial || !carrier.known) return '';
  return carrier.url(parsed.prefix, parsed.serial, parsed.compact);
}

// ---------- Theme ----------
function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem(STORAGE_KEYS.THEME);
  } catch {
    saved = null;
  }
  applyTheme(saved === 'dark' ? 'dark' : 'light');

  $('themeToggleBtn')?.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, next);
    } catch {
      // Ignore storage quota errors
    }
    applyTheme(next);
  });
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const sun = $('themeIconSun');
  const moon = $('themeIconMoon');
  if (sun && moon) {
    sun.classList.toggle('hidden', theme !== 'dark');
    moon.classList.toggle('hidden', theme === 'dark');
  }
}

// ---------- Collapsible Modules & Nav Highlighting ----------
function setSectionExpanded(key, expanded, persist = true) {
  const cfg = COLLAPSIBLE_SECTIONS[key];
  if (!cfg) return;
  const section = $(cfg.sectionId);
  const toggleBtn = $(cfg.toggleId);
  const body = $(cfg.bodyId);
  if (!section || !toggleBtn || !body) return;

  const isOpen = Boolean(expanded);
  state.sections[key] = isOpen;
  section.setAttribute('data-collapsed', isOpen ? 'false' : 'true');
  toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  const label = toggleBtn.querySelector('.toggle-label');
  if (label) label.textContent = isOpen ? 'Collapse' : 'Expand';

  if (isOpen) {
    body.removeAttribute('inert');
  } else {
    body.setAttribute('inert', '');
  }

  if (persist) saveSectionStates();
}

function initCollapsibleSections() {
  // Apply persisted (or default collapsed) state
  Object.keys(COLLAPSIBLE_SECTIONS).forEach((key) => {
    setSectionExpanded(key, state.sections[key], false);
  });

  // Single click listener on header bar handles both header and inner toggle button cleanly
  document.querySelectorAll('.module-header-toggle[data-toggle-section]').forEach((header) => {
    header.addEventListener('click', (e) => {
      if (e.target.closest('a, input, select, textarea')) return;
      const key = header.dataset.toggleSection;
      if (!COLLAPSIBLE_SECTIONS[key]) return;
      setSectionExpanded(key, !state.sections[key], true);
    });
  });

  // Auto-expand collapsible modules when clicking top-nav links
  document.querySelectorAll('.nav-link[href^="#"]').forEach((link) => {
    link.addEventListener('click', (e) => {
      const targetId = link.getAttribute('href')?.slice(1);
      if (!targetId) return;
      if (COLLAPSIBLE_SECTIONS[targetId]) {
        e.preventDefault();
        setSectionExpanded(targetId, true, true);
        setActiveNavLink(targetId);
        // Wait a frame so grid-template-rows begins expanding before scrolling
        requestAnimationFrame(() => {
          $(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        if (history.replaceState) {
          history.replaceState(null, '', `#${targetId}`);
        }
      } else {
        setActiveNavLink(targetId);
      }
    });
  });

  // Auto-expand if opened directly with #calculator or #airlines hash
  const hashKey = window.location.hash.replace('#', '');
  if (COLLAPSIBLE_SECTIONS[hashKey]) {
    setSectionExpanded(hashKey, true, false);
    setActiveNavLink(hashKey);
    requestAnimationFrame(() => {
      $(hashKey)?.scrollIntoView({ behavior: 'auto', block: 'start' });
    });
  }
}

function setActiveNavLink(sectionId) {
  document.querySelectorAll('.nav-link[data-nav-target]').forEach((link) => {
    link.classList.toggle('active', link.dataset.navTarget === sectionId);
  });
}

function initNavScrollSpy() {
  const sectionIds = ['router', 'watchlist', 'calculator', 'airlines'];
  const sections = sectionIds.map((id) => $(id)).filter(Boolean);
  if (!sections.length || typeof IntersectionObserver !== 'function') return;

  const visibleRatios = new Map();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          visibleRatios.set(entry.target.id, entry.intersectionRatio);
        } else {
          visibleRatios.delete(entry.target.id);
        }
      }
      if (visibleRatios.size === 0) return;
      let bestId = '';
      let bestScore = -1;
      for (const id of sectionIds) {
        const ratio = visibleRatios.get(id);
        if (ratio !== undefined && ratio > bestScore) {
          bestScore = ratio;
          bestId = id;
        }
      }
      if (bestId) setActiveNavLink(bestId);
    },
    { rootMargin: '-22% 0px -58% 0px', threshold: [0, 0.15, 0.4, 0.7] }
  );

  sections.forEach((sec) => observer.observe(sec));
}

// ---------- Carrier Override Dropdown ----------
function initCarrierDropdown() {
  const select = $('carrierOverrideSelect');
  if (!select) return;
  const entries = Object.entries(AIR_CARRIERS).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const frag = document.createDocumentFragment();
  for (const [prefix, c] of entries) {
    const opt = document.createElement('option');
    opt.value = prefix;
    opt.textContent = `${c.name} (${prefix} / ${c.iata})`;
    frag.appendChild(opt);
  }
  select.appendChild(frag);

  const count = Object.keys(AIR_CARRIERS).length;
  if ($('navAirlineCount')) $('navAirlineCount').textContent = String(count);
  if ($('heroCarrierCount')) $('heroCarrierCount').textContent = String(count);
}

// ---------- Single MAWB Router ----------
function updateSingleRouter() {
  const raw = $('awbInput').value;
  const override = $('carrierOverrideSelect').value;
  const parsed = parseSingleAwb(raw);
  state.currentParsed = parsed;

  $('clearAwbBtn').classList.toggle('hidden', raw.length === 0);

  const panel = $('detectionPanel');
  const carrierEl = $('detCarrierName');
  const prefixBadge = $('detPrefixBadge');
  const mod7Badge = $('detMod7Badge');
  const routeModeBadge = $('detRouteModeBadge');
  const autoFixBtn = $('autoFixBtn');
  const metaEl = $('detMetaText');
  const actionsRow = $('detActionsRow');
  const trackBtn = $('trackSubmitBtn');
  const portalLink = $('carrierPortalLink');

  panel.classList.remove('state-valid', 'state-warn', 'state-danger');
  prefixBadge.classList.add('hidden');
  mod7Badge.classList.add('hidden');
  routeModeBadge.classList.add('hidden');
  autoFixBtn.classList.add('hidden');
  actionsRow.classList.add('hidden');
  portalLink.classList.add('hidden');
  trackBtn.disabled = true;

  if (parsed.state === 'empty') {
    carrierEl.textContent = 'Ready for Master Air Waybill';
    metaEl.textContent =
      'Paste any 11-digit MAWB with or without hyphens. We validate the IATA Mod-7 check digit and copy the exact format the airline portal expects.';
    return;
  }

  if (parsed.state === 'incomplete') {
    const carrier = parsed.prefix.length === 3 ? resolveCarrier(parsed.prefix, override) : null;
    carrierEl.textContent = carrier ? carrier.name : 'Typing Master Air Waybill...';
    if (carrier && parsed.prefix.length === 3) {
      prefixBadge.textContent = `${carrier.prefix} · ${carrier.iata}`;
      prefixBadge.className = 'badge badge-accent mono';
    }
    metaEl.textContent = `Enter ${parsed.remaining} more digit${parsed.remaining === 1 ? '' : 's'} to complete the 11-digit MAWB.`;
    return;
  }

  if (parsed.state === 'too_long') {
    panel.classList.add('state-danger');
    carrierEl.textContent = 'Too Many Digits for a Single MAWB';
    metaEl.textContent = `Detected ${parsed.length} digits. Standard IATA MAWBs are 11 digits (3-digit prefix + 8-digit serial). Switch to Bulk Manifest Paste for multiple MAWBs.`;
    return;
  }

  // Full 11-digit MAWB parsed (valid or invalid_mod7)
  const carrier = resolveCarrier(parsed.prefix, override);
  carrierEl.textContent = carrier.name;
  prefixBadge.textContent = `${carrier.prefix}${carrier.iata !== '--' ? ' · ' + carrier.iata : ''}`;
  prefixBadge.className = 'badge badge-accent mono';

  if (parsed.valid) {
    panel.classList.add('state-valid');
    mod7Badge.textContent = `Valid Mod-7 (Check ${parsed.checkDigit})`;
    mod7Badge.className = 'badge badge-success';
  } else {
    panel.classList.add('state-warn');
    mod7Badge.textContent = `Check Digit Mismatch (Got ${parsed.checkDigit}, Expected ${parsed.expectedCheckDigit})`;
    mod7Badge.className = 'badge badge-warn';
    autoFixBtn.textContent = `Fix to ${parsed.autoFixedFull}`;
    autoFixBtn.classList.remove('hidden');
  }

  const isDirect = !carrier.manualPaste && carrier.known;
  routeModeBadge.textContent = isDirect ? 'Instant Track' : 'Auto-Copy + Portal';
  routeModeBadge.className = isDirect ? 'badge badge-accent' : 'badge badge-neutral';

  const copyWhat = carrier.copyFormat === 'full' ? `full MAWB (${parsed.full})` : `8-digit serial (${parsed.serial})`;
  if (carrier.hint) {
    metaEl.textContent = carrier.hint;
  } else if (isDirect) {
    metaEl.textContent = `Launches ${carrier.name} tracking directly and copies ${copyWhat} to your clipboard.`;
  } else {
    metaEl.textContent = `Auto-copies ${copyWhat} to your clipboard and opens ${carrier.name} tracking portal for instant paste.`;
  }

  $('copyFullBtn').textContent = parsed.full;
  $('copySerialBtn').textContent = parsed.serial;
  $('copyCompactBtn').textContent = parsed.compact;

  if (carrier.portal) {
    portalLink.href = carrier.portal;
    portalLink.classList.remove('hidden');
  }

  actionsRow.classList.remove('hidden');
  trackBtn.disabled = !carrier.known;
}

function launchSingleTrack() {
  const parsed = state.currentParsed;
  if (!parsed || !parsed.serial) return;
  const override = $('carrierOverrideSelect').value;
  const carrier = resolveCarrier(parsed.prefix, override);
  const url = getTrackUrl(parsed, carrier);
  if (!url) {
    showToast('Select an airline carrier from the dropdown to track');
    return;
  }
  const payload = getCopyPayload(parsed, carrier);

  copyText(payload, carrier.copyFormat === 'full' ? 'Full MAWB' : 'Serial');
  upsertWatchlistItem(parsed, carrier, false);
  window.open(url, '_blank', 'noopener');
}

function initSingleRouter() {
  $('awbInput').addEventListener('input', updateSingleRouter);
  $('carrierOverrideSelect').addEventListener('change', updateSingleRouter);

  $('clearAwbBtn').addEventListener('click', () => {
    $('awbInput').value = '';
    $('carrierOverrideSelect').value = '';
    updateSingleRouter();
    $('awbInput').focus();
  });

  $('autoFixBtn').addEventListener('click', () => {
    if (state.currentParsed?.autoFixedFull) {
      $('awbInput').value = state.currentParsed.autoFixedFull;
      updateSingleRouter();
      showToast(`Fixed Mod-7 check digit: ${state.currentParsed.full}`);
    }
  });

  $('singleTrackForm').addEventListener('submit', (e) => {
    e.preventDefault();
    launchSingleTrack();
  });

  $('copyFullBtn').addEventListener('click', () => {
    if (state.currentParsed?.full) copyText(state.currentParsed.full, 'Full MAWB');
  });
  $('copySerialBtn').addEventListener('click', () => {
    if (state.currentParsed?.serial) copyText(state.currentParsed.serial, '8-digit Serial');
  });
  $('copyCompactBtn').addEventListener('click', () => {
    if (state.currentParsed?.compact) copyText(state.currentParsed.compact, 'Compact MAWB');
  });

  $('saveWatchlistBtn').addEventListener('click', () => {
    const parsed = state.currentParsed;
    if (!parsed?.serial) return;
    const carrier = resolveCarrier(parsed.prefix, $('carrierOverrideSelect').value);
    upsertWatchlistItem(parsed, carrier, true);
    showToast(`Saved ${parsed.full} to Watchlist`);
  });

  document.querySelectorAll('.sample-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchMode('single');
      $('carrierOverrideSelect').value = '';
      $('awbInput').value = btn.dataset.sample || '';
      updateSingleRouter();
      $('awbInput').focus();
    });
  });
}

// ---------- Mode Tabs ----------
function switchMode(mode) {
  state.mode = mode;
  const isSingle = mode === 'single';
  $('tabSingleMode').classList.toggle('active', isSingle);
  $('tabSingleMode').setAttribute('aria-selected', String(isSingle));
  $('tabBulkMode').classList.toggle('active', !isSingle);
  $('tabBulkMode').setAttribute('aria-selected', String(!isSingle));
  $('singleModePanel').classList.toggle('hidden', !isSingle);
  $('bulkModePanel').classList.toggle('hidden', isSingle);
}

// ---------- Bulk Manifest Extractor ----------
function runBulkExtraction() {
  const text = $('bulkInput').value;
  const res = extractBulkAwbs(text);
  state.bulkExtracted = res;

  const summary = $('bulkSummaryBar');
  const list = $('bulkResultsList');
  const hasValid = res.valid.length > 0;

  $('openBulkFiveBtn').disabled = !hasValid;
  $('saveBulkAllBtn').disabled = !hasValid;
  $('exportBulkCsvBtn').disabled = !hasValid;

  if (res.totalFound === 0) {
    summary.classList.remove('hidden');
    summary.textContent = 'No 11-digit MAWB numbers detected in pasted text.';
    list.innerHTML = '';
    return;
  }

  summary.classList.remove('hidden');
  summary.textContent = `Extracted ${res.valid.length} valid MAWB${res.valid.length === 1 ? '' : 's'}${
    res.invalid.length > 0 ? ` and ${res.invalid.length} check-digit mismatch${res.invalid.length === 1 ? '' : 'es'}` : ''
  }.`;

  const savedSet = new Set(state.watchlist.map((w) => w.full));
  const rows = [];
  for (const item of res.valid) {
    const carrier = resolveCarrier(item.prefix);
    const trackUrl = getTrackUrl(item, carrier);
    const isSaved = savedSet.has(item.full);
    rows.push(`
      <div class="bulk-item">
        <div class="det-identity">
          <span class="mono" style="font-weight:700;">${escapeHtml(item.full)}</span>
          <span class="badge badge-accent">${escapeHtml(carrier.name)}</span>
          <span class="badge badge-success">Valid Mod-7</span>
        </div>
        <div class="quick-links">
          <button
            type="button"
            class="btn ${isSaved ? 'btn-soft' : 'btn-secondary'} btn-xs"
            data-bulk-save="${escapeHtml(item.full)}"
          >${isSaved ? '&#10003; Saved' : '+ Watchlist'}</button>
          <button type="button" class="btn btn-secondary btn-xs" data-bulk-copy="${escapeHtml(getCopyPayload(item, carrier))}">Copy</button>
          ${
            trackUrl
              ? `<a href="${escapeHtml(trackUrl)}" target="_blank" rel="noopener" class="btn btn-primary btn-xs" data-bulk-track="${escapeHtml(item.full)}">Track &nearr;</a>`
              : ''
          }
        </div>
      </div>
    `);
  }

  for (const item of res.invalid) {
    const carrier = resolveCarrier(item.prefix);
    rows.push(`
      <div class="bulk-item" style="border-color: var(--warn-border); background: var(--warn-soft);">
        <div class="det-identity">
          <span class="mono" style="font-weight:700;">${escapeHtml(item.full)}</span>
          <span class="badge badge-neutral">${escapeHtml(carrier.name)}</span>
          <span class="badge badge-warn">Invalid Mod-7 (Expected ${item.expectedCheckDigit})</span>
        </div>
        <div class="quick-links">
          <button type="button" class="btn btn-soft btn-xs" data-bulk-fix-from="${escapeHtml(item.full)}" data-bulk-fix-to="${escapeHtml(item.autoFixedFull)}">
            Fix &rarr; ${escapeHtml(item.autoFixedFull)}
          </button>
        </div>
      </div>
    `);
  }

  list.innerHTML = rows.join('');
}

function initBulkMode() {
  $('tabSingleMode').addEventListener('click', () => switchMode('single'));
  $('tabBulkMode').addEventListener('click', () => switchMode('bulk'));
  $('extractBulkBtn').addEventListener('click', runBulkExtraction);

  $('clearBulkBtn').addEventListener('click', () => {
    $('bulkInput').value = '';
    state.bulkExtracted = { valid: [], invalid: [], totalFound: 0 };
    $('bulkSummaryBar').classList.add('hidden');
    $('bulkResultsList').innerHTML = '';
    $('openBulkFiveBtn').disabled = true;
    $('saveBulkAllBtn').disabled = true;
    $('exportBulkCsvBtn').disabled = true;
  });

  $('openBulkFiveBtn').addEventListener('click', () => {
    const batch = state.bulkExtracted.valid
      .map((item) => ({ item, url: getTrackUrl(item, resolveCarrier(item.prefix)) }))
      .filter((entry) => Boolean(entry.url))
      .slice(0, 5);
    batch.forEach(({ url }) => {
      window.open(url, '_blank', 'noopener');
    });
    showToast(`Opened ${batch.length} carrier tab${batch.length === 1 ? '' : 's'}`);
  });

  $('saveBulkAllBtn').addEventListener('click', () => {
    let added = 0;
    for (const item of state.bulkExtracted.valid) {
      const carrier = resolveCarrier(item.prefix);
      upsertWatchlistItem(item, carrier, false);
      added++;
    }
    runBulkExtraction();
    showToast(`Saved ${added} MAWB${added === 1 ? '' : 's'} to Watchlist`);
  });

  $('exportBulkCsvBtn').addEventListener('click', () => {
    const lines = ['MAWB,Prefix,IATA,Airline,Mod7_Valid,Track_URL'];
    for (const item of state.bulkExtracted.valid) {
      const c = resolveCarrier(item.prefix);
      lines.push(`"${item.full}","${item.prefix}","${c.iata}","${c.name.replace(/"/g, '""')}","TRUE","${getTrackUrl(item, c)}"`);
    }
    downloadFile('mawbtrack-bulk-mawbs.csv', lines.join('\n'), 'text/csv');
  });

  $('bulkResultsList').addEventListener('click', (e) => {
    const saveBtn = e.target.closest('[data-bulk-save]');
    if (saveBtn) {
      const full = saveBtn.dataset.bulkSave;
      const item = state.bulkExtracted.valid.find((x) => x.full === full);
      if (item) {
        const carrier = resolveCarrier(item.prefix);
        upsertWatchlistItem(item, carrier, false);
        saveBtn.innerHTML = '&#10003; Saved';
        saveBtn.classList.remove('btn-secondary');
        saveBtn.classList.add('btn-soft');
        showToast(`Saved ${item.full} to Watchlist`);
      }
      return;
    }
    const copyBtn = e.target.closest('[data-bulk-copy]');
    if (copyBtn) {
      copyText(copyBtn.dataset.bulkCopy, 'MAWB');
      return;
    }
    const fixBtn = e.target.closest('[data-bulk-fix-from]');
    if (fixBtn) {
      const from = fixBtn.dataset.bulkFixFrom;
      const to = fixBtn.dataset.bulkFixTo;
      const raw = $('bulkInput').value;
      const compactFrom = from.replace(/-/g, '');
      $('bulkInput').value = raw.replace(from, to).replace(compactFrom, to);
      runBulkExtraction();
      showToast(`Fixed ${from} -> ${to}`);
    }
  });
}

// ---------- Watchlist ----------
function upsertWatchlistItem(parsed, carrier, toastIfExists) {
  const existing = state.watchlist.find((w) => w.full === parsed.full);
  if (existing) {
    existing.updatedAt = Date.now();
    if (toastIfExists) showToast(`${parsed.full} is already in Watchlist`);
  } else {
    state.watchlist.unshift({
      id: parsed.compact,
      full: parsed.full,
      prefix: parsed.prefix,
      serial: parsed.serial,
      compact: parsed.compact,
      carrierName: carrier.name,
      iata: carrier.iata,
      route: '',
      note: '',
      status: 'In Transit',
      pinned: false,
      updatedAt: Date.now(),
    });
  }
  saveWatchlist();
  renderWatchlist();
}

function renderWatchlist() {
  const tbody = $('watchlistTbody');
  const empty = $('watchlistEmpty');
  const wrap = $('watchlistTableWrap');

  const totalCount = state.watchlist.length;
  const pinnedCount = state.watchlist.filter((w) => w.pinned).length;
  const countBadge = $('watchlistCountBadge');
  if (countBadge) {
    if (totalCount === 0) {
      countBadge.textContent = '0 Saved';
    } else if (pinnedCount > 0) {
      countBadge.textContent = `${totalCount} Saved · ${pinnedCount} Pinned`;
    } else {
      countBadge.textContent = `${totalCount} Saved`;
    }
    countBadge.classList.toggle('has-items', totalCount > 0);
  }
  const navWlCount = $('navWatchlistCount');
  if (navWlCount) {
    navWlCount.textContent = String(totalCount);
    navWlCount.classList.toggle('hidden', totalCount === 0);
  }

  const q = state.wlSearch.trim().toLowerCase();
  const filtered = state.watchlist
    .filter((item) => {
      if (state.wlFilter === 'PINNED' && !item.pinned) return false;
      if (state.wlFilter !== 'ALL' && state.wlFilter !== 'PINNED' && item.status !== state.wlFilter) return false;
      if (q) {
        const hay = `${item.full} ${item.compact} ${item.carrierName} ${item.route} ${item.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);

  if (state.watchlist.length === 0) {
    empty.textContent =
      'No MAWBs saved on this device yet. Track or click + Save to Watchlist above to start tracking your active flights.';
    empty.classList.remove('hidden');
    wrap.classList.add('hidden');
    return;
  }

  if (filtered.length === 0) {
    empty.textContent = 'No saved shipments match your current filter.';
    empty.classList.remove('hidden');
    wrap.classList.add('hidden');
    return;
  }

  empty.classList.add('hidden');
  wrap.classList.remove('hidden');

  tbody.innerHTML = filtered
    .map((item) => {
      const carrier = resolveCarrier(item.prefix);
      const trackUrl = getTrackUrl(item, carrier);
      const opts = STATUS_OPTIONS.map(
        (s) => `<option value="${s}" ${item.status === s ? 'selected' : ''}>${s}</option>`
      ).join('');
      return `
        <tr data-wl-id="${escapeHtml(item.id)}" class="${item.pinned ? 'row-pinned' : ''}">
          <td>
            <button
              type="button"
              class="pin-btn ${item.pinned ? 'is-pinned' : ''}"
              data-wl-action="pin"
              aria-pressed="${item.pinned ? 'true' : 'false'}"
              aria-label="${item.pinned ? 'Unpin shipment' : 'Pin shipment'}"
              title="${item.pinned ? 'Pinned — click to unpin' : 'Click to pin shipment'}"
            >
              ${item.pinned ? '&#9733;' : '&#9734;'}
            </button>
          </td>
          <td>
            <div class="awb-row-head">
              <span class="mono" style="font-weight:700;">${escapeHtml(item.full)}</span>
              ${item.pinned ? '<span class="badge badge-warn">Pinned</span>' : ''}
            </div>
            <div style="font-size:12px; color:var(--text-muted);">${escapeHtml(item.carrierName)}</div>
          </td>
          <td>
            <input type="text" class="inline-field mono" data-wl-field="route" value="${escapeHtml(item.route)}" placeholder="ORD -> FRA" />
          </td>
          <td>
            <input type="text" class="inline-field" data-wl-field="note" value="${escapeHtml(item.note)}" placeholder="Flight #, PO, shipper..." />
          </td>
          <td>
            <select class="status-select" data-wl-field="status">${opts}</select>
          </td>
          <td>
            <div class="quick-links">
              ${
                trackUrl
                  ? `<a href="${escapeHtml(trackUrl)}" target="_blank" rel="noopener" class="btn btn-primary btn-xs" data-wl-action="track">Track &nearr;</a>`
                  : ''
              }
              <button type="button" class="btn btn-secondary btn-xs" data-wl-action="copy">Copy</button>
              <button type="button" class="btn btn-ghost btn-xs" data-wl-action="delete" title="Remove">&times;</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function initWatchlist() {
  $('watchlistFilterChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-wl-filter]');
    if (!chip) return;
    state.wlFilter = chip.dataset.wlFilter;
    document.querySelectorAll('#watchlistFilterChips .filter-chip').forEach((c) => {
      c.classList.toggle('active', c === chip);
    });
    renderWatchlist();
  });

  $('watchlistSearch').addEventListener('input', (e) => {
    state.wlSearch = e.target.value;
    renderWatchlist();
  });

  $('watchlistTbody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-wl-id]');
    if (!tr) return;
    const item = state.watchlist.find((w) => w.id === tr.dataset.wlId);
    if (!item) return;

    const btn = e.target.closest('[data-wl-action]');
    if (!btn) return;
    const action = btn.dataset.wlAction;

    if (action === 'pin') {
      item.pinned = !item.pinned;
      saveWatchlist();
      renderWatchlist();
      showToast(item.pinned ? `Pinned ${item.full}` : `Unpinned ${item.full}`);
    } else if (action === 'copy') {
      const carrier = resolveCarrier(item.prefix);
      copyText(getCopyPayload(item, carrier), 'MAWB');
    } else if (action === 'track') {
      const carrier = resolveCarrier(item.prefix);
      copyText(getCopyPayload(item, carrier), 'MAWB');
    } else if (action === 'delete') {
      state.watchlist = state.watchlist.filter((w) => w.id !== item.id);
      saveWatchlist();
      renderWatchlist();
      showToast(`Removed ${item.full}`);
    }
  });

  $('watchlistTbody').addEventListener('change', (e) => {
    const tr = e.target.closest('tr[data-wl-id]');
    if (!tr) return;
    const field = e.target.dataset.wlField;
    if (!field) return;
    const item = state.watchlist.find((w) => w.id === tr.dataset.wlId);
    if (!item) return;
    item[field] = e.target.value;
    item.updatedAt = Date.now();
    saveWatchlist();
  });

  $('copyWatchlistBtn').addEventListener('click', () => {
    if (state.watchlist.length === 0) {
      showToast('Watchlist is empty');
      return;
    }
    const text = state.watchlist
      .map(
        (w) =>
          `${w.full} | ${w.carrierName} | ${w.route || 'Route N/A'} | ${w.status}${w.note ? ' | ' + w.note : ''}`
      )
      .join('\n');
    copyText(text, 'Watchlist');
  });

  $('exportWatchlistCsvBtn').addEventListener('click', () => {
    if (state.watchlist.length === 0) {
      showToast('Watchlist is empty');
      return;
    }
    const rows = ['MAWB,Carrier,Route,Status,Note,Pinned'];
    for (const w of state.watchlist) {
      rows.push(
        `"${w.full}","${w.carrierName.replace(/"/g, '""')}","${(w.route || '').replace(/"/g, '""')}","${w.status}","${(
          w.note || ''
        ).replace(/"/g, '""')}","${w.pinned}"`
      );
    }
    downloadFile('mawbtrack-watchlist.csv', rows.join('\n'), 'text/csv');
  });

  $('clearUnpinnedBtn').addEventListener('click', () => {
    const before = state.watchlist.length;
    state.watchlist = state.watchlist.filter((w) => w.pinned);
    saveWatchlist();
    renderWatchlist();
    showToast(`Cleared ${before - state.watchlist.length} unpinned shipment(s)`);
  });

  renderWatchlist();
}

// ---------- Chargeable Weight & ULD Estimator ----------
function renderCalcTable() {
  const isImp = state.calc.unitSystem === 'imperial';
  const lenUnit = isImp ? 'in' : 'cm';
  const wtUnit = isImp ? 'lb' : 'kg';

  $('thLen').textContent = `Length (${lenUnit})`;
  $('thWid').textContent = `Width (${lenUnit})`;
  $('thHei').textContent = `Height (${lenUnit})`;
  $('thWt').textContent = `Line Gross Wt (${wtUnit})`;

  const tbody = $('calcTbody');
  tbody.innerHTML = state.calc.lines
    .map(
      (line, idx) => `
      <tr data-calc-idx="${idx}">
        <td class="mono" style="color:var(--text-muted);">${idx + 1}</td>
        <td><input type="number" min="0" step="1" class="calc-input" data-calc-field="pieces" value="${escapeHtml(line.pieces)}" placeholder="1" /></td>
        <td><input type="number" min="0" step="0.1" class="calc-input" data-calc-field="length" value="${escapeHtml(line.length)}" placeholder="120" /></td>
        <td><input type="number" min="0" step="0.1" class="calc-input" data-calc-field="width" value="${escapeHtml(line.width)}" placeholder="80" /></td>
        <td><input type="number" min="0" step="0.1" class="calc-input" data-calc-field="height" value="${escapeHtml(line.height)}" placeholder="100" /></td>
        <td><input type="number" min="0" step="0.1" class="calc-input" data-calc-field="weight" value="${escapeHtml(line.weight)}" placeholder="250" /></td>
        <td class="mono" id="calcLineCbm_${idx}">0.000</td>
        <td>
          ${
            state.calc.lines.length > 1
              ? `<button type="button" class="btn btn-ghost btn-xs" data-calc-remove="${idx}" aria-label="Remove row">&times;</button>`
              : ''
          }
        </td>
      </tr>
    `
    )
    .join('');

  recalcDisplay();
}

function recalcDisplay() {
  const res = calculateChargeableWeight(state.calc.lines, {
    unitSystem: state.calc.unitSystem,
    divisor: state.calc.divisor,
  });

  res.lineResults.forEach((lr, idx) => {
    const cell = $(`calcLineCbm_${idx}`);
    if (cell) cell.textContent = lr.lineCbm.toFixed(3);
  });

  const isImp = state.calc.unitSystem === 'imperial';
  $('kpiPieces').textContent = String(res.totalPieces);
  $('kpiCbm').textContent = `${res.totalCbm.toFixed(3)} CBM`;

  if (isImp) {
    $('kpiGross').textContent = `${res.totalGrossLb.toFixed(1)} lb`;
    $('kpiGrossAlt').textContent = `${res.totalGrossKg.toFixed(1)} kg`;
    $('kpiVol').textContent = `${res.volumetricLb.toFixed(1)} lb`;
    $('kpiVolAlt').textContent = `${res.volumetricKg.toFixed(1)} kg`;
    $('kpiChargeable').textContent = `${res.chargeableLb.toFixed(1)} lb`;
  } else {
    $('kpiGross').textContent = `${res.totalGrossKg.toFixed(1)} kg`;
    $('kpiGrossAlt').textContent = `${res.totalGrossLb.toFixed(1)} lb`;
    $('kpiVol').textContent = `${res.volumetricKg.toFixed(1)} kg`;
    $('kpiVolAlt').textContent = `${res.volumetricLb.toFixed(1)} lb`;
    $('kpiChargeable').textContent = `${res.chargeableKg.toFixed(1)} kg`;
  }

  $('kpiRatingBasis').textContent =
    res.chargeableKg > 0 ? `${res.ratingBasis} (1:${state.calc.divisor})` : 'Enter dimensions';
  $('kpiDensity').textContent = `${Math.round(res.densityKgPerCbm)} kg/m³`;

  const banner = $('deckGuidanceBanner');
  banner.classList.remove('level-ok', 'level-info', 'level-warn', 'level-danger');
  if (res.maxHeightCm > 0) {
    banner.classList.add(`level-${res.deckLevel}`);
    $('deckGuidanceText').textContent = res.deckGuidance;
  } else {
    $('deckGuidanceText').textContent =
      'Enter piece dimensions to check passenger lower-deck (160 cm) vs. main-deck freighter clearance.';
  }
  $('deckMaxHeightBadge').textContent = `Max H: ${Math.round(res.maxHeightCm)} cm`;

  const calcChip = $('calcSummaryChip');
  if (calcChip) {
    calcChip.classList.remove('is-active', 'is-warn', 'is-danger');
    if (res.chargeableKg > 0) {
      const chgLabel = isImp
        ? `${res.chargeableLb.toFixed(1)} lb`
        : `${res.chargeableKg.toFixed(1)} kg`;
      calcChip.textContent = `${chgLabel} Chg · ${res.ratingBasis}`;
      if (res.deckLevel === 'danger') {
        calcChip.classList.add('is-danger');
      } else if (res.deckLevel === 'warn') {
        calcChip.classList.add('is-warn');
      } else {
        calcChip.classList.add('is-active');
      }
    } else {
      const factorLabel = state.calc.divisor === 5000 ? 'Express 1:5000' : 'IATA 1:6000';
      calcChip.textContent = `${factorLabel} · Ready`;
    }
  }
}

function initCalculator() {
  // Populate ULD reference table
  $('uldRefTbody').innerHTML = ULD_SPECS.map(
    (u) => `
    <tr>
      <td class="mono" style="font-weight:700;">${escapeHtml(u.code)}</td>
      <td><span class="badge ${u.deck === 'Main Deck' ? 'badge-warn' : 'badge-neutral'}">${escapeHtml(u.deck)}</span></td>
      <td class="mono">${u.maxL} &times; ${u.maxW} &times; ${u.maxH}</td>
      <td class="mono">${u.maxGrossKg.toLocaleString()} kg</td>
      <td class="mono">${u.volumeCbm.toFixed(1)} CBM</td>
      <td>${escapeHtml(u.aircraft)}</td>
    </tr>
  `
  ).join('');

  $('divisor6000Btn').addEventListener('click', () => {
    state.calc.divisor = 6000;
    $('divisor6000Btn').classList.add('active');
    $('divisor5000Btn').classList.remove('active');
    recalcDisplay();
  });

  $('divisor5000Btn').addEventListener('click', () => {
    state.calc.divisor = 5000;
    $('divisor5000Btn').classList.add('active');
    $('divisor6000Btn').classList.remove('active');
    recalcDisplay();
  });

  $('unitMetricBtn').addEventListener('click', () => {
    state.calc.unitSystem = 'metric';
    $('unitMetricBtn').classList.add('active');
    $('unitImperialBtn').classList.remove('active');
    renderCalcTable();
  });

  $('unitImperialBtn').addEventListener('click', () => {
    state.calc.unitSystem = 'imperial';
    $('unitImperialBtn').classList.add('active');
    $('unitMetricBtn').classList.remove('active');
    renderCalcTable();
  });

  $('calcTbody').addEventListener('input', (e) => {
    const tr = e.target.closest('tr[data-calc-idx]');
    if (!tr) return;
    const idx = Number(tr.dataset.calcIdx);
    const field = e.target.dataset.calcField;
    if (!field || !state.calc.lines[idx]) return;

    state.calc.lines[idx][field] = e.target.value;

    // Auto-add a new blank row when the user starts typing in the last row
    if (idx === state.calc.lines.length - 1 && e.target.value.trim() !== '') {
      state.calc.lines.push(createEmptyCalcLine());
      const newIdx = state.calc.lines.length - 1;
      const newRow = document.createElement('tr');
      newRow.dataset.calcIdx = String(newIdx);
      newRow.innerHTML = `
        <td class="mono" style="color:var(--text-muted);">${newIdx + 1}</td>
        <td><input type="number" min="0" step="1" class="calc-input" data-calc-field="pieces" value="" placeholder="1" /></td>
        <td><input type="number" min="0" step="0.1" class="calc-input" data-calc-field="length" value="" placeholder="120" /></td>
        <td><input type="number" min="0" step="0.1" class="calc-input" data-calc-field="width" value="" placeholder="80" /></td>
        <td><input type="number" min="0" step="0.1" class="calc-input" data-calc-field="height" value="" placeholder="100" /></td>
        <td><input type="number" min="0" step="0.1" class="calc-input" data-calc-field="weight" value="" placeholder="250" /></td>
        <td class="mono" id="calcLineCbm_${newIdx}">0.000</td>
        <td><button type="button" class="btn btn-ghost btn-xs" data-calc-remove="${newIdx}" aria-label="Remove row">&times;</button></td>
      `;
      $('calcTbody').appendChild(newRow);
    }

    recalcDisplay();
  });

  $('calcTbody').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-calc-remove]');
    if (!rm) return;
    const idx = Number(rm.dataset.calcRemove);
    state.calc.lines.splice(idx, 1);
    if (state.calc.lines.length === 0) state.calc.lines.push(createEmptyCalcLine());
    renderCalcTable();
  });

  $('resetCalcBtn').addEventListener('click', () => {
    state.calc.lines = [createEmptyCalcLine()];
    renderCalcTable();
  });

  $('copyCalcSummaryBtn').addEventListener('click', () => {
    const res = calculateChargeableWeight(state.calc.lines, {
      unitSystem: state.calc.unitSystem,
      divisor: state.calc.divisor,
    });
    const summary = [
      `MAWBTrack Airfreight Quote Summary (1:${state.calc.divisor})`,
      `Pieces: ${res.totalPieces} | Volume: ${res.totalCbm.toFixed(3)} CBM`,
      `Gross Weight: ${res.totalGrossKg.toFixed(1)} kg (${res.totalGrossLb.toFixed(1)} lb)`,
      `Volumetric Weight: ${res.volumetricKg.toFixed(1)} kg (${res.volumetricLb.toFixed(1)} lb)`,
      `Chargeable Weight: ${res.chargeableKg.toFixed(1)} kg (${res.chargeableLb.toFixed(1)} lb) — ${res.ratingBasis}`,
      `Deck Clearance: ${res.deckGuidance} (Max H: ${Math.round(res.maxHeightCm)} cm)`,
    ].join('\n');
    copyText(summary, 'Quote Summary');
  });

  renderCalcTable();
}

// ---------- Airline Directory ----------
function renderCarrierDirectory() {
  const q = state.dir.search.trim().toLowerCase();
  const entries = Object.entries(AIR_CARRIERS).filter(([prefix, c]) => {
    if (state.dir.region !== 'ALL' && c.region !== state.dir.region) return false;
    if (state.dir.deepLinkOnly && c.manualPaste) return false;
    if (state.dir.freighterOnly && !c.freighter) return false;
    if (q) {
      const hay = `${prefix} ${c.iata} ${c.name} ${c.region}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  entries.sort((a, b) => {
    if (state.dir.sort === 'name') return a[1].name.localeCompare(b[1].name);
    return a[0].localeCompare(b[0]);
  });

  const totalCount = Object.keys(AIR_CARRIERS).length;
  $('carrierCountMeta').textContent = `Showing ${entries.length} of ${totalCount} air cargo airlines`;

  const summaryChip = $('airlinesSummaryChip');
  if (summaryChip) {
    const isFiltered = entries.length !== totalCount;
    summaryChip.textContent = isFiltered
      ? `${entries.length} of ${totalCount} Shown`
      : `${totalCount} Airlines · Directory`;
    summaryChip.classList.toggle('is-active', isFiltered);
  }

  $('carrierDirectoryGrid').innerHTML = entries
    .map(([prefix, c]) => {
      const isDirect = !c.manualPaste;
      return `
        <article class="carrier-card">
          <div>
            <div class="carrier-card-top">
              <span class="carrier-prefix">${escapeHtml(prefix)}</span>
              <span class="badge badge-neutral mono">${escapeHtml(c.iata)}</span>
            </div>
            <div class="carrier-name">${escapeHtml(c.name)}</div>
            <div class="carrier-tags">
              <span class="badge ${isDirect ? 'badge-accent' : 'badge-neutral'}">${
                isDirect ? 'Instant Track' : 'Auto-Copy + Portal'
              }</span>
              ${c.freighter ? '<span class="badge badge-success">Freighter</span>' : ''}
            </div>
          </div>
          <div class="carrier-card-actions">
            <button type="button" class="btn btn-secondary btn-xs" data-select-prefix="${escapeHtml(prefix)}">Use in Tracker</button>
            <a href="${escapeHtml(c.portal)}" target="_blank" rel="noopener" class="btn btn-ghost btn-xs">Portal &nearr;</a>
          </div>
        </article>
      `;
    })
    .join('');
}

function initCarrierDirectory() {
  $('regionFilterChips').addEventListener('click', (e) => {
    const regionBtn = e.target.closest('[data-region]');
    if (regionBtn) {
      state.dir.region = regionBtn.dataset.region;
      document.querySelectorAll('#regionFilterChips [data-region]').forEach((b) => {
        b.classList.toggle('active', b === regionBtn);
      });
      renderCarrierDirectory();
      return;
    }

    const toggleBtn = e.target.closest('[data-toggle]');
    if (toggleBtn) {
      if (toggleBtn.dataset.toggle === 'deeplink') {
        state.dir.deepLinkOnly = !state.dir.deepLinkOnly;
        toggleBtn.classList.toggle('active', state.dir.deepLinkOnly);
      } else if (toggleBtn.dataset.toggle === 'freighter') {
        state.dir.freighterOnly = !state.dir.freighterOnly;
        toggleBtn.classList.toggle('active', state.dir.freighterOnly);
      }
      renderCarrierDirectory();
    }
  });

  $('carrierSearchInput').addEventListener('input', (e) => {
    state.dir.search = e.target.value;
    renderCarrierDirectory();
  });

  $('carrierSortSelect').addEventListener('change', (e) => {
    state.dir.sort = e.target.value;
    renderCarrierDirectory();
  });

  $('carrierDirectoryGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-select-prefix]');
    if (!btn) return;
    const prefix = btn.dataset.selectPrefix;
    switchMode('single');
    $('carrierOverrideSelect').value = prefix;
    if (!$('awbInput').value.trim()) {
      $('awbInput').value = `${prefix}-`;
    }
    updateSingleRouter();
    $('router').scrollIntoView({ behavior: 'smooth' });
    $('awbInput').focus();
    showToast(`Selected ${AIR_CARRIERS[prefix]?.name || prefix}`);
  });

  renderCarrierDirectory();
}

// ---------- Modals (Pro Waitlist & Feedback/Sponsor) ----------
function openModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add('open');
  el.querySelectorAll('.status-box').forEach((box) => {
    box.classList.add('hidden');
    box.classList.remove('ok', 'err');
    box.textContent = '';
  });
}

function closeModal(id) {
  const el = $(id);
  if (el) el.classList.remove('open');
}

function setStatusBox(el, text, isOk) {
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden', 'ok', 'err');
  el.classList.add(isOk ? 'ok' : 'err');
}

function syncFeedbackMailto() {
  const topic = $('fbTopic')?.value || 'Feedback';
  const reference = $('fbRef')?.value.trim() || '';
  const details = $('fbDetails')?.value.trim() || '';
  const mailBody = encodeURIComponent(`Topic: ${topic}\nRef: ${reference}\n\n${details}`);
  if ($('fbMailtoLink')) {
    $('fbMailtoLink').href = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('MAWBTrack: ' + topic)}&body=${mailBody}`;
  }
}

function initModals() {
  ['openProBtn', 'removeAdsProBtn', 'footerProBtn'].forEach((id) => {
    $(id)?.addEventListener('click', () => openModal('proModal'));
  });

  ['reserveAdTopBtn', 'reserveAdMidBtn'].forEach((id) => {
    $(id)?.addEventListener('click', () => {
      $('fbTopic').value = 'Sponsorship / Advertising Inquiry';
      syncFeedbackMailto();
      openModal('feedbackModal');
    });
  });

  $('footerFeedbackBtn')?.addEventListener('click', () => {
    $('fbTopic').value = 'Missing Airline Prefix';
    syncFeedbackMailto();
    openModal('feedbackModal');
  });

  ['fbTopic', 'fbRef', 'fbDetails'].forEach((id) => {
    $(id)?.addEventListener('input', syncFeedbackMailto);
    $(id)?.addEventListener('change', syncFeedbackMailto);
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.remove('open');
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'));
    }
  });

  $('proWaitlistForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('waitlistEmail').value.trim();
    const role = $('waitlistRole').value;
    const status = $('waitlistStatusMsg');
    const btn = $('waitlistSubmitBtn');
    const origLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Submitting...';

    try {
      const resp = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role }),
      });
      const data = await resp.json();
      setStatusBox(status, data.message || data.error || 'Request received.', resp.ok);
      if (resp.ok) {
        $('waitlistEmail').value = '';
        showToast('Joined MAWBTrack Pro waitlist');
      }
    } catch {
      setStatusBox(status, `Network error — please email ${FEEDBACK_EMAIL} directly.`, false);
    } finally {
      btn.disabled = false;
      btn.textContent = origLabel;
    }
  });

  $('feedbackForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const topic = $('fbTopic').value;
    const reference = $('fbRef').value.trim();
    const details = $('fbDetails').value.trim();
    const status = $('fbStatusMsg');
    const btn = $('fbSubmitBtn');
    const origLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Sending...';
    syncFeedbackMailto();

    try {
      const resp = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, reference, details }),
      });
      const data = await resp.json();
      setStatusBox(status, data.message || data.error || 'Message sent.', resp.ok);
      if (resp.ok) {
        $('fbRef').value = '';
        $('fbDetails').value = '';
        showToast('Message sent to support@mawbtrack.com');
      }
    } catch {
      setStatusBox(status, `Network error — click "Email ${FEEDBACK_EMAIL}" to send directly.`, false);
    } finally {
      btn.disabled = false;
      btn.textContent = origLabel;
    }
  });
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------- Boot ----------
function init() {
  initTheme();
  initCarrierDropdown();
  initSingleRouter();
  initBulkMode();
  initWatchlist();
  initCalculator();
  initCarrierDirectory();
  initCollapsibleSections();
  initNavScrollSpy();
  initModals();
  updateSingleRouter();
}

init();
