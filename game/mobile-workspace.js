const byId = id => document.getElementById(id);
const BUILD_TAB_KEY = 'highrise.ui.build-tab.v1';
const ROOM_FILTER_MIN = 8;

function registerTabs(sheet, onSelect) {
  const tabs = [...sheet.querySelectorAll('[role="tab"]')];
  const scrollContainer = sheet.querySelector('.workspace-sheet-content');
  const activate = (tab, focus = false, remember = false) => {
    const changed = tab.getAttribute('aria-selected') !== 'true';
    for (const candidate of tabs) {
      const current = candidate === tab;
      candidate.setAttribute('aria-selected', String(current));
      candidate.tabIndex = current ? 0 : -1;
      byId(candidate.getAttribute('aria-controls')).hidden = !current;
    }
    scrollContainer.scrollTop = 0;
    if (remember) onSelect?.(tab, changed);
    if (focus) tab.focus({ preventScroll: true });
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab, true, true));
    tab.addEventListener('keydown', event => {
      const last = tabs.length - 1;
      const next = {
        ArrowLeft: tabs[index === 0 ? last : index - 1],
        ArrowRight: tabs[index === last ? 0 : index + 1],
        Home: tabs[0],
        End: tabs[last],
      }[event.key];
      if (!next) return;
      event.preventDefault();
      activate(next, true, true);
    });
  });
  return activate;
}

export function initMobileWorkspace() {
  const compact = matchMedia('(max-width: 720px)');
  const build = byId('build-sheet');
  const info = byId('info-sheet');
  const feedback = byId('build-feedback');
  const towerMessage = byId('message');
  const clearBuildFeedback = () => {
    if (!feedback.hidden && towerMessage.classList.contains('error') && towerMessage.textContent === feedback.textContent) {
      towerMessage.textContent = '';
      towerMessage.classList.remove('error');
    }
    feedback.hidden = true;
    feedback.textContent = '';
  };
  let lastBuildTab;
  try {
    const saved = byId(localStorage.getItem(BUILD_TAB_KEY));
    if (saved?.matches('[role="tab"]') && build.contains(saved)) lastBuildTab = saved;
  } catch {
    // Das zuletzt gewählte Menü bleibt auch ohne lokalen Speicher in dieser Sitzung erhalten.
  }
  const activateBuild = registerTabs(build, (tab, changed) => {
    lastBuildTab = tab;
    if (changed) clearBuildFeedback();
    try { localStorage.setItem(BUILD_TAB_KEY, tab.id); } catch { /* Lokaler Speicher ist optional. */ }
  });
  const activateInfo = registerTabs(info);
  const viewport = byId('viewport');
  const outlets = [...document.querySelectorAll('[data-compact-target]')].map(node => {
    const home = document.createComment('Desktop');
    node.before(home);
    return { node, home, compactTarget: byId(node.dataset.compactTarget) };
  });
  const extension = document.querySelector('.layout-tools');
  const legend = byId('heatmap-key');
  const category = byId('build-room-category');
  const roomCards = [...byId('build-list').children];
  const updateRoomFilters = () => {
    const availableCount = roomCards.filter(card => !card.hidden).length;
    byId('build-room-filter').hidden = availableCount < ROOM_FILTER_MIN;
    if (availableCount < ROOM_FILTER_MIN) category.value = 'all';
    for (const card of roomCards) {
      card.toggleAttribute('data-filtered', category.value !== 'all' && card.dataset.roomCategory !== category.value);
    }
  };
  category.addEventListener('change', () => {
    updateRoomFilters();
    build.querySelector('.workspace-sheet-content').scrollTop = 0;
  });
  let desktopExtensionOpen = extension.open;
  const place = () => {
    if (compact.matches) desktopExtensionOpen = extension.open;
    else {
      if (build.open) build.close();
      if (info.open) info.close();
    }
    for (const { node, home, compactTarget } of outlets) {
      if (compact.matches) compactTarget.append(node);
      else home.after(node);
    }
    extension.open = compact.matches || desktopExtensionOpen;
    legend.open = !compact.matches;
  };
  compact.addEventListener('change', place);
  place();

  byId('info-open').addEventListener('click', () => {
    info.showModal();
    activateInfo(byId('info-overview'), true);
  });
  return {
    compact,
    isOpen: () => build.open || info.open,
    updateRoomFilters,
    openBuild(defaultTab) {
      clearBuildFeedback();
      build.showModal();
      activateBuild(lastBuildTab ?? byId(defaultTab), true);
    },
    closeBuild() {
      if (!build.open) return;
      build.close();
      viewport.focus({ preventScroll: true });
    },
    closeInfo() {
      if (info.open) info.close();
    },
    updateEvents() {
      byId('info-marker').hidden = ['day-event', 'vip-event', 'fire-event', 'overdraft-info'].every(id => byId(id).hidden);
    },
  };
}
