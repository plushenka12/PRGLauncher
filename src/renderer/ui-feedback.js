// Non-intrusive feedback for users and assistive technologies.
(function exposeFeedback(global) {
  function createFeedbackUi(documentRef = document) {
    function announce(message, options = {}) {
      const region = documentRef.getElementById('app-live-region');
      if (!region) return;
      region.dataset.kind = options.kind || 'status';
      region.textContent = '';
      requestAnimationFrame(() => { region.textContent = String(message || ''); });
    }

    function setBusy(element, busy, label) {
      if (!element) return;
      element.setAttribute('aria-busy', busy ? 'true' : 'false');
      if (label) element.setAttribute('aria-label', label);
      if ('disabled' in element) element.disabled = Boolean(busy);
    }

    function renderState(container, state, { title, detail = '', icon = '✦' } = {}) {
      if (!container) return;
      const safeTitle = String(title || (state === 'loading' ? 'Завантаження…' : state === 'error' ? 'Щось пішло не так' : 'Поки порожньо'));
      const safeDetail = String(detail || '');
      const wrapper = documentRef.createElement('div');
      wrapper.className = `ui-state ui-state-${['loading', 'error', 'empty', 'success'].includes(state) ? state : 'empty'}`;
      const symbol = documentRef.createElement('span');
      symbol.className = 'ui-state-icon';
      symbol.setAttribute('aria-hidden', 'true');
      symbol.textContent = icon;
      const heading = documentRef.createElement('strong');
      heading.textContent = safeTitle;
      wrapper.append(symbol, heading);
      if (safeDetail) { const description = documentRef.createElement('small'); description.textContent = safeDetail; wrapper.appendChild(description); }
      container.replaceChildren(wrapper);
      container.dataset.state = state;
    }

    // A short offer to take back what was just done. One at a time; it waits
    // while the pointer or the keyboard focus is on it.
    let closeUndo = null;
    function offerUndo(message, label, onUndo, { ms = 8000 } = {}) {
      closeUndo?.();
      const toast = documentRef.createElement('div');
      toast.className = 'undo-toast';
      toast.setAttribute('role', 'status');
      const text = documentRef.createElement('span');
      text.textContent = message;
      const button = documentRef.createElement('button');
      button.type = 'button';
      button.textContent = label;
      toast.append(text, button);
      let timer = null;
      const close = () => { clearTimeout(timer); toast.remove(); if (closeUndo === close) closeUndo = null; };
      const wait = () => { clearTimeout(timer); timer = setTimeout(close, ms); };
      const hold = () => clearTimeout(timer);
      toast.addEventListener('mouseenter', hold);
      toast.addEventListener('mouseleave', wait);
      toast.addEventListener('focusin', hold);
      toast.addEventListener('focusout', wait);
      button.onclick = () => { close(); onUndo(); };
      documentRef.body.append(toast);
      closeUndo = close;
      wait();
      return close;
    }

    return { announce, setBusy, renderState, offerUndo };
  }

  global.createFeedbackUi = createFeedbackUi;
})(window);
