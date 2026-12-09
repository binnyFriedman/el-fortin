// The small-screen menu: one button that opens and closes the list of spreads.

const OPEN_MENU_CLASS = 'has-open-menu';

export function createMenu(toggle, menu) {
  const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';

  const setOpen = (open) => {
    menu.classList.toggle('is-open', open);
    document.documentElement.classList.toggle(OPEN_MENU_CLASS, open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Cerrar' : 'Menú';
  };

  toggle.addEventListener('click', () => setOpen(!isOpen()));
  menu.addEventListener('click', (event) => {
    if (event.target.closest('a')) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen()) return;
    setOpen(false);
    toggle.focus();
  });
}
