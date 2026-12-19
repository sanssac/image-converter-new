/**
 * Accordion Components Module
 * Manages accessible expand/collapse transitions for mobile drawer accordions and FAQ items.
 */
export function initAccordions() {
  if (document.documentElement.dataset.accordionsInit === '1') return;
  document.documentElement.dataset.accordionsInit = '1';

  // ── Drawer Accordion Transition Controls ──
  const accordionBtns = document.querySelectorAll('.drawer-accordion-btn');
  accordionBtns.forEach((btn) => {
    const content = btn.nextElementSibling;
    const initiallyExpanded = btn.getAttribute('aria-expanded') === 'true';
    if (content) {
      content.inert = !initiallyExpanded;
      content.setAttribute('aria-hidden', String(!initiallyExpanded));
      content.style.maxHeight = initiallyExpanded ? 'none' : '0px';

      content.addEventListener('transitionend', (ev) => {
        if (ev.propertyName !== 'max-height') return;
        if (btn.getAttribute('aria-expanded') === 'true') {
          content.style.maxHeight = 'none';
        }
      });
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isExpanded = btn.getAttribute('aria-expanded') === 'true';
      const nextExpanded = !isExpanded;
      btn.setAttribute('aria-expanded', String(nextExpanded));

      if (content) {
        content.inert = !nextExpanded;
        content.setAttribute('aria-hidden', String(!nextExpanded));
        if (nextExpanded) {
          content.style.maxHeight = content.scrollHeight + 'px';
        } else {
          if (content.style.maxHeight === 'none' || !content.style.maxHeight) {
            content.style.maxHeight = content.scrollHeight + 'px';
            void content.offsetHeight;
          }
          content.style.maxHeight = '0px';
        }
      }
    });
  });

  // ── FAQ Accordion with dynamic scrollHeight animation ──
  const faqItems = Array.from(document.querySelectorAll('.faq-item'));
  const hasPreOpened = faqItems.some((it) => it.classList.contains('open'));

  faqItems.forEach((item, i) => {
    const question = item.querySelector('.faq-question');
    const answer = item.querySelector('.faq-answer');
    if (!question) return;

    const isOpen = item.classList.contains('open') || (!hasPreOpened && i === 0);
    if (isOpen) {
      item.classList.add('open');
      question.setAttribute('aria-expanded', 'true');
      if (answer) {
        answer.style.maxHeight = 'none';
      }
    } else {
      question.setAttribute('aria-expanded', 'false');
      if (answer) {
        answer.style.maxHeight = '0px';
      }
    }

    if (answer) {
      answer.addEventListener('transitionend', (ev) => {
        if (ev.propertyName !== 'max-height') return;
        if (item.classList.contains('open')) {
          answer.style.maxHeight = 'none';
        }
      });
    }

    question.addEventListener('click', () => {
      const currentlyOpen = item.classList.contains('open');
      const nextOpen = !currentlyOpen;

      if (answer) {
        if (nextOpen) {
          item.classList.add('open');
          question.setAttribute('aria-expanded', 'true');
          answer.style.maxHeight = answer.scrollHeight + 'px';
        } else {
          if (answer.style.maxHeight === 'none' || !answer.style.maxHeight) {
            answer.style.maxHeight = answer.scrollHeight + 'px';
            void answer.offsetHeight;
          }
          item.classList.remove('open');
          question.setAttribute('aria-expanded', 'false');
          answer.style.maxHeight = '0px';
        }
      } else {
        item.classList.toggle('open', nextOpen);
        question.setAttribute('aria-expanded', String(nextOpen));
      }
    });
  });

  window.addEventListener(
    'resize',
    () => {
      accordionBtns.forEach((btn) => {
        if (btn.getAttribute('aria-expanded') === 'true') {
          const content = btn.nextElementSibling;
          if (content && content.style.maxHeight !== 'none') {
            content.style.maxHeight = content.scrollHeight + 'px';
          }
        }
      });
      faqItems.forEach((item) => {
        if (item.classList.contains('open')) {
          const answer = item.querySelector('.faq-answer');
          if (answer && answer.style.maxHeight !== 'none') {
            answer.style.maxHeight = answer.scrollHeight + 'px';
          }
        }
      });
    },
    { passive: true }
  );
}
