const byId = id => document.getElementById(id);

function registerTabs(sheet) {
  const tabs = [...sheet.querySelectorAll('[role="tab"]')];
  const scrollContainer = sheet.querySelector('.workspace-sheet-content');
  const activate = (tab, focus = false) => {
    for (const candidate of tabs) {
      const current = candidate === tab;
      candidate.setAttribute('aria-selected', String(current));
      candidate.tabIndex = current ? 0 : -1;
      byId(candidate.getAttribute('aria-controls')).hidden = !current;
    }
    scrollContainer.scrollTop = 0;
    if (focus) tab.focus({ preventScroll: true });
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab, true));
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
      activate(next, true);
    });
  });
  return activate;
}

export function initMobileWorkspace() {
  const compact = matchMedia('(max-width: 720px)');
  const build = byId('build-sheet');
  const info = byId('info-sheet');
  const activateBuild = registerTabs(build);
  const activateInfo = registerTabs(info);
  const viewport = byId('viewport');
  const outlets = [...document.querySelectorAll('[data-compact-target]')].map(node => {
    const home = document.createComment('Desktop');
    node.before(home);
    return { node, home, compactTarget: byId(node.dataset.compactTarget) };
  });
  const extension = document.querySelector('.layout-tools');
  const legend = byId('heatmap-key');
  const catalog = byId('build-list');
  const locks = byId('locked-rooms');
  const lockedList = byId('locked-room-list');
  const roomCards = [...catalog.children];
  const updateCatalogue = () => {
    const locked = compact.matches ? roomCards.filter(card => card.disabled) : [];
    const available = roomCards.filter(card => !locked.includes(card));
    // Bei einer Freischaltung bleibt die Reihenfolge der Baukarte erhalten.
    for (const [container, cards] of [[catalog, available], [lockedList, locked]]) {
      if (container.children.length === cards.length && cards.every((card, index) => container.children[index] === card)) continue;
      for (const card of cards) container.append(card);
    }
    locks.hidden = !locked.length;
  };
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
    updateCatalogue();
  };
  compact.addEventListener('change', place);
  place();

  byId('info-open').addEventListener('click', () => {
    info.showModal();
    activateInfo(byId('info-overview'), true);
  });
  return {
    isOpen: () => build.open || info.open,
    openBuild(tab) {
      byId('build-feedback').hidden = true;
      build.showModal();
      activateBuild(byId(tab), true);
    },
    closeBuild() {
      if (!build.open) return;
      build.close();
      viewport.focus({ preventScroll: true });
    },
    closeInfo() {
      if (info.open) info.close();
    },
    updateCatalogue,
    updateEvents() {
      byId('info-marker').hidden = ['day-event', 'vip-event', 'fire-event', 'overdraft-info'].every(id => byId(id).hidden);
    },
  };
}
