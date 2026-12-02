/**
 * ══════════════════════════════════════════════════════════════════════
 *  JCompass — Profile Photos
 *  Load AFTER enhancements.js on index.html.
 *
 *  · Owner of an account OR an ADMIN can upload / remove its photo
 *  · Photos are cropped square, resized to 128px and stored as a small
 *    JPEG data URL via the set_user_avatar RPC (see avatar.sql)
 *  · Needs no edits to app.js: it paints over the existing initials
 *    avatars (header, top bar pill, staff lists, pickers, users table)
 * ══════════════════════════════════════════════════════════════════════
 */
(function () {
  'use strict';

  const JC = window.JC;
  if (!JC || !JC.CONFIG || !JC.Session) { console.warn('[Avatar] window.JC missing'); return; }

  const CONFIG    = JC.CONFIG;
  const CACHE_KEY = (JC.CACHE_PREFIX || 'jcompass_') + 'avatars';
  const SIZE      = 128;      // output px (square)
  const QUALITY   = 0.82;     // JPEG quality
  const MAX_SRC   = 10 * 1024 * 1024;
  const REFRESH_MS = 2 * 60 * 1000;

  let sb = null;
  const client = () => sb || (sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY));

  let users = [];            // [{ id, name, avatar }]
  let me = null;             // { id, name, role }
  let paintQueued = false;

  /* ── Helpers ───────────────────────────────────────────────────── */
  const toast = msg => {
    if (typeof window.triggerNotificationToast === 'function') window.triggerNotificationToast(msg);
    else console.log('[Avatar]', msg);
  };
  const byId   = id   => users.find(u => String(u.id) === String(id)) || null;
  const byName = name => users.find(u => (u.name || '').toLowerCase() === String(name || '').toLowerCase()) || null;
  const isAdmin = () => !!me && me.role === 'ADMIN';
  const canEdit = u => !!me && !!u && (isAdmin() || String(u.id) === String(me.id));

  function setUsers(list) {
    users = (list || []).map(u => ({ id: u.id, name: u.name, avatar: u.avatar || null }));
    const s = JC.Session.user && JC.Session.user();
    if (s) { const mine = byName(s.name); me = { id: mine ? mine.id : s.id, name: s.name, role: s.role }; }
  }

  /* ── Load / cache ──────────────────────────────────────────────── */
  async function loadAvatars() {
    const token = JC.Session.getToken && JC.Session.getToken();
    if (!token) return;
    try {
      const { data, error } = await client().rpc('list_user_avatars', { p_token: token });
      if (error) { console.warn('[Avatar] list failed:', error.message); return; }
      setUsers(data);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(users)); } catch {}
      schedulePaint();
    } catch (e) { console.warn('[Avatar] load error:', e); }
  }

  /* ── Image → 128×128 square JPEG data URL ─────────────────────── */
  async function loadBitmap(file) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(file); } catch {}
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload  = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')); };
      img.src = url;
    });
  }

  async function toSquareDataUrl(file) {
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) throw new Error('Please choose a JPG, PNG or WebP image.');
    if (file.size > MAX_SRC) throw new Error('Image is too large (max 10 MB).');
    const bmp = await loadBitmap(file);
    const w = bmp.width, h = bmp.height, s = Math.min(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';                       // PNG transparency → white
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.drawImage(bmp, (w - s) / 2, (h - s) / 2, s, s, 0, 0, SIZE, SIZE);
    if (bmp.close) bmp.close();
    return canvas.toDataURL('image/jpeg', QUALITY);
  }

  /* ── Save / remove (server enforces owner-or-admin) ───────────── */
  async function saveAvatar(user, dataUrlOrNull) {
    if (!canEdit(user)) { toast('You can only change your own photo.'); return false; }
    const token = JC.Session.getToken();
    try {
      const { error } = await client().rpc('set_user_avatar', {
        p_token: token, p_user_id: user.id, p_avatar: dataUrlOrNull
      });
      if (error) { toast('Photo update failed: ' + error.message); return false; }
    } catch (e) { toast('Could not reach the server.'); return false; }

    user.avatar = dataUrlOrNull;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(users)); } catch {}
    if (typeof window.logAudit === 'function') {
      try { window.logAudit(dataUrlOrNull ? 'update_avatar' : 'remove_avatar', 'user', user.id, user.name, dataUrlOrNull ? 'Photo updated' : 'Photo removed'); } catch {}
    }
    schedulePaint();
    toast(dataUrlOrNull ? '✓ Photo updated.' : '✓ Photo removed.');
    return true;
  }

  function pickAndUpload(user) {
    if (!canEdit(user)) { toast('You can only change your own photo.'); return; }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp';
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      try { await saveAvatar(user, await toSquareDataUrl(file)); }
      catch (e) { toast(e.message || 'Could not process that image.'); }
    };
    input.click();
  }

  async function removeAvatar(user) {
    if (!canEdit(user)) { toast('You can only change your own photo.'); return; }
    if (!user.avatar) { toast('No photo to remove.'); return; }
    if (!confirm('Remove the photo for "' + user.name + '"?')) return;
    await saveAvatar(user, null);
  }

  /* ── Painting ──────────────────────────────────────────────────── */
  function applyTo(el, user) {
    const val = user && user.avatar ? user.avatar : '';
    if (el._jcAv === val) return;                    // unchanged
    el._jcAv = val;
    if (val) {
      el.style.backgroundImage = 'url("' + val + '")';
      el.classList.add('jc-has-photo');
    } else {
      el.style.backgroundImage = '';
      el.classList.remove('jc-has-photo');
    }
  }

  // Find which account a small avatar belongs to by looking for a known
  // name in the text of its nearby container (longest name wins).
  function resolveByContext(el) {
    if (!users.length) return null;
    let node = el.parentElement;
    for (let i = 0; i < 4 && node; i++, node = node.parentElement) {
      const text = (node.textContent || '').toLowerCase();
      let best = null;
      for (const u of users) {
        const n = (u.name || '').toLowerCase();
        if (n && text.includes(n) && (!best || n.length > best.name.length)) best = { name: n, user: u };
      }
      if (best) return best.user;
    }
    return null;
  }

  function ensureUsersTableButtons() {
    document.querySelectorAll('#usersTableBody tr').forEach(tr => {
      const cells = tr.querySelectorAll('td');
      if (cells.length < 2 || cells[0].querySelector('.jc-av-btn')) return;
      const u = byName(cells[1].textContent.trim());
      if (!u) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'jc-av-btn';
      btn.dataset.jcUid = u.id;
      btn.title = canEdit(u) ? 'Change photo' : u.name;
      btn.textContent = cells[0].textContent.trim().slice(0, 2);
      btn.addEventListener('click', () => { if (canEdit(u)) openEditor(u); });
      cells[0].insertBefore(btn, cells[0].firstChild);
    });
  }

  function ensureTraySection() {
    const body = document.querySelector('#controlTray .tray-body');
    if (!body || !me) return;
    let sec = document.getElementById('jcAvatarTraySection');
    if (!sec) {
      sec = document.createElement('div');
      sec.id = 'jcAvatarTraySection';
      sec.className = 'customizer-field jc-av-tray';
      sec.innerHTML =
        '<label class="customizer-label">Profile Photo</label>' +
        '<div class="jc-av-tray-row">' +
          '<div class="jc-av-preview" data-jc-uid=""></div>' +
          '<div class="jc-av-tray-btns">' +
            '<button class="tray-action-btn" data-jc-act="upload" type="button">📷 Upload photo</button>' +
            '<button class="tray-action-btn" data-jc-act="remove" data-jc-remove type="button">🗑 Remove photo</button>' +
          '</div>' +
        '</div>';
      body.insertBefore(sec, body.firstChild);
      sec.querySelector('[data-jc-act="upload"]').addEventListener('click', () => { const u = byId(me.id); if (u) pickAndUpload(u); });
      sec.querySelector('[data-jc-act="remove"]').addEventListener('click', () => { const u = byId(me.id); if (u) removeAvatar(u); });
    }
    const prev = sec.querySelector('.jc-av-preview');
    if (prev) { prev.dataset.jcUid = me.id; prev.textContent = (me.name || '?').slice(0, 2).toUpperCase(); }
  }

  function paint() {
    paintQueued = false;
    if (!users.length) return;

    // 1) Current user — header chip + top bar pill
    const mine = me ? byId(me.id) : null;
    ['avatarBadgeIcon', 'topbarAvatar'].forEach(id => {
      const el = document.getElementById(id);
      if (el) applyTo(el, mine);
    });

    // 2) Small avatars in staff lists, pickers, member cards, project chips
    document.querySelectorAll('.staff-avatar-mini, .mini-avatar').forEach(el => {
      applyTo(el, resolveByContext(el));
    });

    // 3) Controls we inject (users table, tray section, modal preview)
    ensureUsersTableButtons();
    ensureTraySection();
    document.querySelectorAll('[data-jc-uid]').forEach(el => {
      const u = byId(el.dataset.jcUid);
      applyTo(el, u);
    });
    document.querySelectorAll('[data-jc-remove]').forEach(btn => {
      const owner = btn.closest('[data-jc-owner]');
      const u = owner ? byId(owner.dataset.jcOwner) : (me ? byId(me.id) : null);
      btn.disabled = !(u && u.avatar);
    });
  }

  function schedulePaint() {
    if (paintQueued) return;
    paintQueued = true;
    requestAnimationFrame(paint);
  }

  /* ── Editor modal (Admin editing someone else's photo) ─────────── */
  function closeEditor() {
    document.getElementById('jcAvOverlay')?.remove();
  }

  function openEditor(user) {
    closeEditor();
    const ov = document.createElement('div');
    ov.id = 'jcAvOverlay';
    ov.className = 'jc-av-overlay';
    ov.innerHTML =
      '<div class="jc-av-modal" role="dialog" aria-modal="true" data-jc-owner="' + String(user.id).replace(/[^\w-]/g, '') + '">' +
        '<div class="jc-av-modal-title"></div>' +
        '<div class="jc-av-preview jc-av-preview-lg" data-jc-uid="' + String(user.id).replace(/[^\w-]/g, '') + '"></div>' +
        '<div class="jc-av-modal-btns">' +
          '<button class="card-action-btn" data-jc-act="upload" type="button">📷 Upload photo</button>' +
          '<button class="card-action-btn" data-jc-act="remove" data-jc-remove type="button">🗑 Remove photo</button>' +
          '<button class="card-action-btn" data-jc-act="close" type="button">Close</button>' +
        '</div>' +
        '<div class="jc-av-hint">JPG, PNG or WebP · cropped to a square</div>' +
      '</div>';
    ov.querySelector('.jc-av-modal-title').textContent = user.name;
    ov.querySelector('.jc-av-preview').textContent = (user.name || '?').slice(0, 2).toUpperCase();
    ov.addEventListener('click', e => { if (e.target === ov) closeEditor(); });
    ov.querySelector('[data-jc-act="upload"]').addEventListener('click', () => pickAndUpload(user));
    ov.querySelector('[data-jc-act="remove"]').addEventListener('click', () => removeAvatar(user));
    ov.querySelector('[data-jc-act="close"]').addEventListener('click', closeEditor);
    document.body.appendChild(ov);
    schedulePaint();
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeEditor(); });

  /* ── Boot ──────────────────────────────────────────────────────── */
  (async function boot() {
    // Instant paint from cache, then refresh from the server
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (Array.isArray(cached)) setUsers(cached);
    } catch {}

    new MutationObserver(schedulePaint).observe(document.body, { childList: true, subtree: true });

    let session = null;
    try { session = await JC.Session.verify(); } catch {}
    if (!session) return;

    me = { id: session.user.id, name: session.user.name, role: session.user.role };
    await loadAvatars();

    setInterval(() => { if (!document.hidden) loadAvatars(); }, REFRESH_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) loadAvatars(); });
  })();

  JC.Avatar = { reload: loadAvatars, edit: openEditor, upload: pickAndUpload, remove: removeAvatar };
})();
