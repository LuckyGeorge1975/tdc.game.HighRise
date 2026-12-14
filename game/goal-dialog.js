const byId = id => document.getElementById(id);

function listItems(id, entries, createItem) {
  const list = byId(id);
  list.replaceChildren(...entries.map(createItem));
  list.hidden = !entries.length;
  byId(`${id}-empty`).hidden = Boolean(entries.length);
}

export function initGoalDialog(onClose) {
  const dialog = byId('goal-dialog');
  dialog.addEventListener('close', onClose);

  return {
    isOpen: () => dialog.open,
    show({ name, reward, rooms, events, eventsEnabled }) {
      byId('goal-dialog-name').textContent = name;
      byId('goal-dialog-reward').textContent = reward;
      listItems('goal-rooms', rooms, name => {
        const item = document.createElement('li');
        item.textContent = name;
        return item;
      });
      listItems('goal-events', events, ({ title, text }) => {
        const item = document.createElement('li');
        const label = document.createElement('strong');
        label.textContent = title;
        const description = document.createElement('p');
        description.textContent = text;
        item.append(label, description);
        return item;
      });
      byId('goal-events-disabled').hidden = eventsEnabled || !events.length;
      dialog.showModal();
    },
  };
}
