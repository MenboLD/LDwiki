export function createDrawer({ store, trigger, drawer, backdrop, closeButton, viewButtons }) {
  const open = () => {
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    backdrop.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
  };

  const close = () => {
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    backdrop.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  };

  trigger.addEventListener('click', open);
  closeButton.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  viewButtons.forEach((button) => {
    button.setAttribute('aria-current', String(button.dataset.viewButton === store.get('view')));
    button.addEventListener('click', () => {
      store.set('view', button.dataset.viewButton);
      close();
    });
  });

  store.subscribe('view', (view) => {
    viewButtons.forEach((button) => {
      button.setAttribute('aria-current', String(button.dataset.viewButton === view));
    });
    close();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
}
