let appData        = { projects: [], entries: [] };
let recentProjects  = [];
let extrasExpanded  = false;
let idleTimer       = null;
let idleArmed       = false;  // the 10 s auto-close only runs on the project list
let openRowName     = null;   // project whose Sell/Build/Other tray is open
let rowEls          = {};     // project name → row element
const WORK_TYPES    = ['Sell', 'Build', 'Other'];
let settings        = DEFAULT_SETTINGS;

// Closes after 10 s without a click or key — but only counts while this tab is
// actually in front of you. If Brave is behind another app, the question
// waits instead of disappearing unseen.
function resetIdleTimer() {
  clearTimeout(idleTimer);
  if (!idleArmed || !document.hasFocus()) return;
  idleTimer = setTimeout(closeUnanswered, 10000);
}

function closeUnanswered() {
  addTrace('closed', 'no answer within 10 s').finally(closeSelf);
}

document.addEventListener('click', resetIdleTimer);
document.addEventListener('keydown', resetIdleTimer);
window.addEventListener('focus', resetIdleTimer);
window.addEventListener('blur', () => clearTimeout(idleTimer));

// ── Data layer ────────────────────────────────────────────────────────────

async function loadAppData() {
  appData = await loadData();
  appData.projects = appData.projects || [];
  appData.entries  = appData.entries  || [];
}

async function saveAppData() {
  try { await saveData(appData); }
  catch (e) { console.error('Save failed:', e); }
}

// Extension tabs can't window.close() themselves reliably — remove the tab instead.
function closeSelf() {
  chrome.tabs.getCurrent(tab => { if (tab) chrome.tabs.remove(tab.id); });
}

function upsertProject(name) {
  const idx = appData.projects.findIndex(p => p.name === name);
  if (idx >= 0) appData.projects[idx].lastUsed = Date.now();
  else appData.projects.push({ name, lastUsed: Date.now() });
  saveAppData();
}

const FIXED_PROJECTS  = ['Internal', 'Non-work'];

// Colours come from shared.js, like the Logbook and the Projects page.
function projectColor(name) {
  return colorFor(name, appData.projects);
}

function logEntry(project, workType) {
  appData.entries.push({ timestamp: new Date().toISOString(), project, workType });
  if (!FIXED_PROJECTS.includes(project)) upsertProject(project);
  else saveAppData();
}

// ── Screens ───────────────────────────────────────────────────────────────

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

function done(label) {
  idleArmed = false;
  clearTimeout(idleTimer);
  document.getElementById('confirmation-msg').textContent = label;
  showScreen('screen-done');
  setTimeout(() => {
    closeSelf();
    setTimeout(() => {
      extrasExpanded = false;
      renderProjects();
      showScreen('screen-project');
    }, 200);
  }, 1500);
}

// ── Project list ──────────────────────────────────────────────────────────

function appendProjectItem(container, p, keyNum) {
  const isFixed = FIXED_PROJECTS.includes(p.name);
  const row = document.createElement('div');
  row.className = 'project-row';

  const btn = document.createElement('button');
  btn.className = 'row-btn';
  btn.style.borderLeft = `3px solid ${projectColor(p.name)}`;

  const nameSpan = document.createElement('span');
  nameSpan.className = 'project-name';
  nameSpan.textContent = p.name;
  btn.appendChild(nameSpan);

  if (keyNum) {
    const keySpan = document.createElement('span');
    keySpan.className = 'key';
    keySpan.textContent = keyNum;
    btn.appendChild(keySpan);
  }

  btn.addEventListener('click', () => selectProject(p.name));

  if (!isFixed) {
    const tray = document.createElement('div');
    tray.className = 'type-tray';
    WORK_TYPES.forEach(type => {
      const tb = document.createElement('button');
      tb.className = 'type-btn';
      tb.textContent = type;
      tb.tabIndex = -1;
      tb.addEventListener('click', () => pickProject(p.name, type));
      tray.appendChild(tb);
    });
    rowEls[p.name] = row;
    row.appendChild(btn);
    row.appendChild(tray);
  } else {
    row.appendChild(btn);
  }

  if (!isFixed) {
    row.classList.add('has-menu');
    const dotsBtn = document.createElement('button');
    dotsBtn.className = 'dots-btn';
    dotsBtn.setAttribute('aria-label', 'Project actions');
    dotsBtn.textContent = '···';

    const menu = document.createElement('div');
    menu.className = 'project-menu';
    menu.hidden = true;

    const renameItem = document.createElement('button');
    renameItem.className = 'menu-item';
    renameItem.textContent = 'Rename project';
    menu.appendChild(renameItem);

    dotsBtn.addEventListener('click', e => {
      e.stopPropagation();
      const isOpen = !menu.hidden;
      closeAllMenus();
      if (!isOpen) {
        menu.hidden = false;
        dotsBtn.classList.add('active');
      }
    });

    renameItem.addEventListener('click', e => {
      e.stopPropagation();
      closeAllMenus();
      startRename(p, nameSpan, btn, dotsBtn);
    });

    menu.addEventListener('click', e => e.stopPropagation());

    row.appendChild(dotsBtn);
    row.appendChild(menu);
  }

  container.appendChild(row);
}

function closeAllMenus() {
  document.querySelectorAll('.project-menu').forEach(m => m.hidden = true);
  document.querySelectorAll('.dots-btn').forEach(d => d.classList.remove('active'));
}

async function renameProject(oldName, newName) {
  if (!newName || newName === oldName) return false;
  if (appData.projects.some(p => p.name === newName)) return false;
  const proj = appData.projects.find(p => p.name === oldName);
  if (!proj) return false;
  proj.name = newName;
  appData.entries.forEach(e => { if (e.project === oldName) e.project = newName; });
  await saveAppData();
  return true;
}

function startRename(p, nameSpan, btn, dotsBtn) {
  const originalName = p.name;
  let cancelled = false;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'rename-input';
  input.value = originalName;

  btn.style.pointerEvents = 'none';
  dotsBtn.style.opacity = '0';
  nameSpan.replaceWith(input);

  input.addEventListener('click', e => e.stopPropagation());

  function restore(name) {
    nameSpan.textContent = name;
    input.replaceWith(nameSpan);
    btn.style.pointerEvents = '';
    dotsBtn.style.opacity = '';
  }

  input.addEventListener('blur', async () => {
    if (cancelled) { restore(originalName); return; }
    const newName = input.value.trim();
    const ok = await renameProject(originalName, newName);
    restore(ok ? newName : originalName);
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    if (e.key === 'Escape') { cancelled = true; input.blur(); }
  });

  input.focus();
  input.select();
}

function renderProjects() {
  const all = appData.projects
    .filter(p => !FIXED_PROJECTS.includes(p.name))
    .sort((a, b) => b.lastUsed - a.lastUsed);

  recentProjects = all.slice(0, 3);
  recentProjects.push({ name: 'Internal' });
  recentProjects.push({ name: 'Non-work' });
  const extras = all.slice(3);

  const container = document.getElementById('project-buttons');
  container.innerHTML = '';
  rowEls = {};
  container.style.cssText = 'display:flex;flex-direction:column;gap:0.625rem;';

  recentProjects.forEach((p, i) => appendProjectItem(container, p, i + 1));

  if (extras.length > 0) {
    const extrasDiv = document.createElement('div');
    extrasDiv.style.cssText = `display:${extrasExpanded ? 'flex' : 'none'};flex-direction:column;gap:0.625rem;`;
    extras.forEach(p => appendProjectItem(extrasDiv, p, null));
    container.appendChild(extrasDiv);

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'btn-expand';
    toggleBtn.textContent = extrasExpanded ? '▲' : '▼';
    toggleBtn.addEventListener('click', () => {
      extrasExpanded = !extrasExpanded;
      renderProjects();
    });
    container.appendChild(toggleBtn);
  }

  // Keep the tray open across re-renders (e.g. expanding extras)
  if (openRowName && rowEls[openRowName]) rowEls[openRowName].classList.add('open');
  else openRowName = null;
}

function openTypes(name) {
  closeTypes();
  const row = rowEls[name];
  if (!row) return;
  closeAllMenus();
  row.classList.add('open');
  openRowName = name;
}

function closeTypes() {
  document.querySelectorAll('.project-row.open').forEach(r => r.classList.remove('open'));
  openRowName = null;
}

// Click / number key on a project: fixed ones log directly, others open the tray
function selectProject(name) {
  if (FIXED_PROJECTS.includes(name) || !settings.askType) { pickProject(name); return; }
  if (openRowName === name) closeTypes();
  else openTypes(name);
}

function pickProject(name, workType = null) {
  openRowName = null;
  logEntry(name, workType);
  done(workType ? `Logged: ${name} · ${workType}` : `Logged: ${name}`);
}

// ── New project flow ──────────────────────────────────────────────────────

document.getElementById('btn-new-project').addEventListener('click', () => {
  document.getElementById('new-project-input').classList.add('visible');
  document.getElementById('new-project-name').focus();
});

function confirmNewProject() {
  const input = document.getElementById('new-project-name');
  const name  = input.value.trim();
  if (!name) return;
  upsertProject(name);
  input.value = '';
  document.getElementById('new-project-input').classList.remove('visible');
  renderProjects();
  selectProject(name);
}

document.getElementById('btn-confirm-project').addEventListener('click', confirmNewProject);
document.getElementById('new-project-name').addEventListener('keydown', e => {
  if (e.key === 'Enter') confirmNewProject();
});

// ── Keyboard shortcuts ────────────────────────────────────────────────────

document.addEventListener('keydown', e => {
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  if (document.querySelector('.screen.active').id !== 'screen-project') return;

  if (e.key === 'Escape' && openRowName) { closeTypes(); return; }

  const idx = parseInt(e.key) - 1;
  if (isNaN(idx) || idx < 0) return;

  // Tray open: 1/2/3 = Sell/Build/Other
  if (openRowName) {
    if (idx < WORK_TYPES.length) pickProject(openRowName, WORK_TYPES[idx]);
    return;
  }
  if (idx < recentProjects.length) selectProject(recentProjects[idx].name);
});

document.addEventListener('click', closeAllMenus);

// ── Init ──────────────────────────────────────────────────────────────────

async function init() {
  const wantsNewProject = location.hash === '#new-project';
  const manual          = location.hash === '#now';   // "Log now" from the toolbar
  settings = await loadSettings();
  if (manual) history.replaceState(null, '', location.pathname);
  if (!isLoggingTime(settings) && !wantsNewProject && !manual) {
    showScreen('screen-blocked');
    return;
  }
  await loadAppData();
  renderProjects();
  showScreen('screen-project');
  idleArmed = true;
  resetIdleTimer();
  if (wantsNewProject) {
    document.getElementById('btn-new-project').click();
    history.replaceState(null, '', location.pathname + location.search);
  }
}

init();
