(() => {
  const $ = (s) => document.querySelector(s);
  const form = $('#form'), input = $('#url'), pasteBtn = $('#paste'), clearBtn = $('#clear');
  const submit = $('#submit'), submitLabel = $('#submit-label');
  const errorBox = $('#error'), errorText = $('#error-text');
  const skeleton = $('#skeleton'), result = $('#result');

  // One icon set (Lucide paths), one stroke width.
  const ICONS = {
    clipboard: '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
  };
  const ic = (n, c = 'size-5') =>
    `<svg class="${c} shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
  document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = ic(el.dataset.icon)));

  const MSG = {
    empty: 'Tempel tautan video TikTok terlebih dahulu.',
    invalid: 'Tautan tidak valid. Gunakan tautan dari tiktok.com, vt.tiktok.com, atau vm.tiktok.com.',
    not_found: 'Video tidak ditemukan. Video mungkin privat, sudah dihapus, atau dibatasi di wilayahmu.',
    upstream: 'Layanan pengambil video sedang bermasalah. Coba lagi beberapa saat lagi.',
    rate: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.',
    network: 'Tidak dapat terhubung ke server. Periksa koneksi internetmu.',
    expired: 'Tautan unduhan sudah kedaluwarsa. Ambil ulang videonya, lalu coba lagi.',
    clipboard: 'Browser tidak mengizinkan akses clipboard. Tempel manual dengan Ctrl+V atau tekan lama.',
  };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isTikTok = (v) => {
    try {
      const u = new URL(v);
      return /^https?:$/.test(u.protocol) && /(^|\.)tiktok\.com$/i.test(u.hostname);
    } catch { return false; }
  };
  // Accept share text like "Lihat video ini https://vt.tiktok.com/xyz/"
  const extractUrl = (v) => (v.match(/https?:\/\/\S+/) || [v.trim()])[0];

  const showError = (key) => {
    errorText.textContent = MSG[key] || MSG.upstream;
    errorBox.hidden = false;
  };
  const reset = () => { errorBox.hidden = true; result.hidden = true; skeleton.hidden = true; };
  const syncClear = () => { clearBtn.hidden = !input.value; };

  // Theme
  $('#theme').addEventListener('click', () => {
    const dark = document.documentElement.classList.toggle('dark');
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch {}
  });

  // Paste / clear
  pasteBtn.addEventListener('click', async () => {
    try {
      input.value = extractUrl(await navigator.clipboard.readText());
      syncClear();
      input.focus();
    } catch {
      showError('clipboard');
    }
  });
  clearBtn.addEventListener('click', () => { input.value = ''; syncClear(); reset(); input.focus(); });
  input.addEventListener('input', syncClear);

  // Fetch info
  async function fetchInfo(url) {
    let res;
    try { res = await fetch('/api/info?url=' + encodeURIComponent(url)); }
    catch { throw 'network'; }
    if (res.status === 429) throw 'rate';
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw data.error === 'invalid_url' ? 'invalid' : data.error === 'not_found' ? 'not_found' : 'upstream';
    return data;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    reset();
    const url = extractUrl(input.value);
    if (!url) return showError('empty');
    if (!isTikTok(url)) return showError('invalid');

    input.value = url;
    syncClear();
    submit.disabled = true;
    submitLabel.textContent = 'Memproses';
    skeleton.hidden = false;
    try {
      render(await fetchInfo(url));
    } catch (key) {
      showError(typeof key === 'string' ? key : 'upstream');
    } finally {
      skeleton.hidden = true;
      submit.disabled = false;
      submitLabel.textContent = 'Download';
    }
  });

  // Result card
  function render(d) {
    const btn = (it, i) => {
      const primary = it.type === 'video' && i === 0;
      const cls = primary
        ? 'bg-indigo-600 text-white hover:bg-indigo-700'
        : 'border border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800';
      return `<button type="button" data-id="${esc(it.id)}" data-type="${esc(it.type)}"
        class="dl inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium disabled:opacity-60 ${cls}">
        ${ic(it.type === 'audio' ? 'music' : 'download')}<span>${esc(it.label)}</span></button>`;
    };
    result.innerHTML = `
      <div class="mx-auto aspect-[9/16] w-full max-w-[200px] shrink-0 overflow-hidden rounded-xl bg-slate-200 sm:mx-0 dark:bg-slate-800">
        ${d.preview
          ? `<video src="${esc(d.preview)}" ${d.thumbnail ? `poster="${esc(d.thumbnail)}"` : ''} controls playsinline preload="metadata" class="size-full object-cover"></video>`
          : d.thumbnail ? `<img src="${esc(d.thumbnail)}" alt="" class="size-full object-cover">` : ''}
      </div>
      <div class="flex min-w-0 flex-1 flex-col gap-2 py-1 sm:pr-1">
        ${d.author ? `<p class="text-sm font-medium text-slate-500 dark:text-slate-400">@${esc(d.author.replace(/^@/, ''))}</p>` : ''}
        ${d.title ? `<p class="line-clamp-3 break-words text-base">${esc(d.title)}</p>` : ''}
        <div class="mt-auto flex flex-col gap-2 pt-2">${d.items.map(btn).join('')}</div>
        <p id="dl-error" role="alert" hidden class="text-sm text-red-700 dark:text-red-300"></p>
      </div>`;
    result.hidden = false;
    result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // Download through the server proxy, saved as a blob so the browser
  // downloads the file instead of opening a new tab.
  result.addEventListener('click', async (e) => {
    const b = e.target.closest('.dl');
    if (!b || b.disabled) return;
    const label = b.querySelector('span:last-child'), old = label.textContent;
    const err = $('#dl-error');
    err.hidden = true;
    b.disabled = true;
    label.textContent = 'Mengunduh';
    try {
      const res = await fetch('/api/download?id=' + encodeURIComponent(b.dataset.id));
      if (!res.ok) throw res.status === 410 ? 'expired' : 'upstream';
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const name = (cd.match(/filename="([^"]+)"/) || [])[1] || (b.dataset.type === 'audio' ? 'tiktok.mp3' : 'tiktok.mp4');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      label.textContent = 'Tersimpan';
      setTimeout(() => { label.textContent = old; b.disabled = false; }, 2000);
    } catch (k) {
      err.textContent = MSG[typeof k === 'string' ? k : 'network'];
      err.hidden = false;
      label.textContent = old;
      b.disabled = false;
    }
  });
})();
