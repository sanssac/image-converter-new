/**
 * Sticky Header Module
 * Enhances header with a 'scrolled' class on page scroll using requestAnimationFrame throttling.
 */
export function initStickyHeader() {
  const headerEl = document.querySelector('header');
  if (!headerEl || headerEl.dataset.stickyInit === '1') return;
  headerEl.dataset.stickyInit = '1';

  let scrolling = false;
  const update = () => {
    if (window.scrollY > 40) {
      headerEl.classList.add('scrolled');
    } else {
      headerEl.classList.remove('scrolled');
    }
    scrolling = false;
  };

  window.addEventListener(
    'scroll',
    () => {
      if (!scrolling) {
        scrolling = true;
        window.requestAnimationFrame(update);
      }
    },
    { passive: true }
  );
  update();
}
