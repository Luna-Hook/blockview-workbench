'use strict';
(function (G) {
  function mount(
    container,
    { open, store = G.WorkbenchSavedBuilds?.create(), confirm = G.confirm?.bind(G) } = {},
  ) {
    if (!container) return null;
    if (typeof open !== 'function' || !store)
      throw Error('Saved-build controls require an opener and a local store.');
    const D = container.ownerDocument;
    const controls = D.createElement('div');
    controls.className = 'minor-row saved-builds-controls';
    const label = D.createElement('label');
    label.textContent = 'Saved builds';
    label.style.minWidth = '0';
    label.style.maxWidth = '100%';
    const menu = D.createElement('select');
    menu.setAttribute('aria-label', 'Open a saved build');
    menu.style.maxWidth = 'min(100%, 22rem)';
    label.append(' ', menu);
    const button = (name, click) => {
      const b = D.createElement('button');
      b.type = 'button';
      b.textContent = name;
      b.addEventListener('click', click);
      return b;
    };
    const remove = button('Remove selected', () => forget(false)),
      wipe = button('Clear library', () => forget(true));
    const desc = D.createElement('p');
    desc.className = 'help';
    desc.textContent =
      'Imports are saved in this browser. Clearing site data removes these local copies.';
    const status = D.createElement('p');
    status.className = 'help';
    status.setAttribute('role', 'status');
    const folder = D.createElement('details');
    folder.className = 'flyout';
    const summary = D.createElement('summary');
    summary.textContent = 'Manage';
    const box = D.createElement('div');
    box.className = 'flyout-body';
    box.append(desc, remove, wipe);
    folder.append(summary, box);
    controls.append(label, folder);
    container.append(controls, status);
    let entries = [],
      selected = '',
      busy = false,
      revision = 0,
      selectionVersion = 0;
    menu.addEventListener('focus', () => {
      folder.open = false;
    });
    let timer;
    const say = (t) => {
      status.textContent = t || '';
      if (G.document) {
        clearTimeout(timer);
        if (t)
          timer = setTimeout(() => {
            status.textContent = '';
          }, 5200);
      }
    };
    const enabled = () => {
      menu.disabled = busy || !entries.length;
      folder.hidden = !entries.length;
      remove.disabled = busy || !selected;
      wipe.disabled = busy || !entries.length;
    };
    function options() {
      const none = D.createElement('option');
      none.value = '';
      none.textContent = entries.length ? 'Choose a saved build' : 'No saved builds yet';
      menu.replaceChildren(none);
      for (const e of entries) {
        const op = D.createElement('option');
        op.value = e.id;
        op.textContent = e.displayName === e.filename ? e.filename : e.displayName + ' · ' + e.filename;
        op.title = op.textContent;
        menu.append(op);
      }
      if (!entries.some((e) => e.id === selected)) selected = '';
      menu.value = selected;
      enabled();
    }
    async function refresh() {
      const seq = ++revision;
      try {
        const next = await store.list();
        if (seq === revision) {
          entries = next;
          options();
        }
        return next;
      } catch (e) {
        if (seq === revision) say(e.message || 'The saved library is unavailable.');
        return null;
      }
    }
    function clearSelection() {
      selectionVersion++;
      selected = '';
      menu.value = '';
      say('');
      enabled();
    }
    async function remember(file, displayName, { isCurrent = () => true, ...opts } = {}) {
      const version = selectionVersion;
      try {
        const e = await store.save(file, displayName, opts);
        if (version === selectionVersion && isCurrent()) {
          selected = e.id;
          say('Saved locally: ' + e.displayName);
        }
        await refresh();
        return e;
      } catch (e) {
        say(
          'Could not save this build locally. ' + (e.message || 'The browser storage is unavailable.'),
        );
        return null;
      }
    }
    async function forget(all) {
      if (busy) return;
      const id = selected;
      if (!all && !id) return;
      const entry = entries.find((e) => e.id === id);
      const prompt = all
        ? 'Remove all ' +
          entries.length +
          ' saved builds from this browser? This does not delete your original files.'
        : 'Remove “' +
          (entry?.displayName || 'this build') +
          '” from this browser? This does not delete the original file.';
      if (!confirm?.(prompt)) return;
      folder.open = false;
      busy = true;
      enabled();
      try {
        if (all) await store.clear();
        else await store.remove(id);
        selected = '';
        await refresh();
        say(all ? 'Saved library cleared.' : 'Saved build removed.');
      } catch (e) {
        say(e.message || 'Could not remove the saved build.');
      } finally {
        busy = false;
        enabled();
      }
    }
    menu.addEventListener('change', async () => {
      if (busy) return;
      const id = menu.value;
      if (!id) {
        selected = '';
        enabled();
        return;
      }
      const entry = entries.find((e) => e.id === id),
        prev = selected,
        version = ++selectionVersion;
      busy = true;
      enabled();
      say('Opening saved build…');
      try {
        const f = await store.get(id);
        if (!f) {
          await refresh();
          throw Error('This build was removed from the library.');
        }
        if (version !== selectionVersion) return;
        const result = await open(f, entry);
        if (version !== selectionVersion) return;
        if (result === false) throw Error('The saved build could not be opened.');
        selected = id;
        menu.value = id;
        say('Opened saved build: ' + entry.displayName);
      } catch (e) {
        if (version === selectionVersion) {
          selected = entries.some((x) => x.id === prev) ? prev : '';
          menu.value = selected;
          say(e.message || 'Could not open saved build.');
        }
      } finally {
        busy = false;
        enabled();
      }
    });
    options();
    void refresh();
    return { remember, refresh, store, clearSelection };
  }
  const api = { mount };
  if (typeof module === 'object') module.exports = api;
  else G.WorkbenchSavedUI = api;
})(typeof globalThis === 'object' ? globalThis : this);
