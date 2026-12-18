(() => {
  const socket = io();

  // DOM refs - Auth
  const authView = document.getElementById('auth-view');
  const authTabLogin = document.getElementById('auth-tab-login');
  const authTabRegister = document.getElementById('auth-tab-register');
  const authForm = document.getElementById('auth-form');
  const authUsernameInput = document.getElementById('auth-username-input');
  const authPasswordInput = document.getElementById('auth-password-input');
  const toggleAuthPassBtn = document.getElementById('toggle-auth-pass');
  const authConfirmWrap = document.getElementById('auth-confirm-wrap');
  const authConfirmInput = document.getElementById('auth-confirm-input');
  const authErrorMsg = document.getElementById('auth-error-msg');
  const authSubmitBtn = document.getElementById('auth-submit-btn');

  // DOM refs - Lobby
  const lobbyView = document.getElementById('lobby-view');
  const roomView = document.getElementById('room-view');
  const currentUsernameLabel = document.getElementById('current-username-label');
  const adminBadge = document.getElementById('admin-badge');
  const lobbyGrid = document.getElementById('lobby-grid');
  const trainerCardName = document.getElementById('trainer-card-name');
  const trainerCardRole = document.getElementById('trainer-card-role');
  const createRoomCard = document.getElementById('create-room-card');
  const logoutBtn = document.getElementById('logout-btn');
  const joinCodeInput = document.getElementById('join-code-input');
  const joinCodeBtn = document.getElementById('join-code-btn');
  const createRoomForm = document.getElementById('create-room-form');
  const dropZone = document.getElementById('drop-zone');
  const romFileInput = document.getElementById('rom-file-input');
  const romUrlInput = document.getElementById('rom-url-input');
  const selectedFileLabel = document.getElementById('selected-file-label');
  const roomNameInput = document.getElementById('room-name-input');
  const systemSelect = document.getElementById('system-select');
  const coreSelect = document.getElementById('core-select');
  const uploadProgressWrap = document.getElementById('upload-progress-wrap');
  const uploadProgressFill = document.getElementById('upload-progress-fill');
  const uploadProgressText = document.getElementById('upload-progress-text');
  const createRoomBtn = document.getElementById('create-room-btn');
  const roomsList = document.getElementById('rooms-list');
  const refreshRoomsBtn = document.getElementById('refresh-rooms-btn');
  const roomSearchInput = document.getElementById('room-search-input');
  const systemFilterPills = document.getElementById('system-filter-pills');
  const heroRoomsCount = document.getElementById('hero-rooms-count');
  const heroOnlineCount = document.getElementById('hero-online-count');

  // DOM refs - Room
  const leaveRoomBtn = document.getElementById('leave-room-btn');
  const roomSystemBadge = document.getElementById('room-system-badge');
  const roomTitle = document.getElementById('room-title');
  const roomCodeLabel = document.getElementById('room-code-label');
  const copyInviteBtn = document.getElementById('copy-invite-btn');
  const toggleWorldBtn = document.getElementById('toggle-world-btn');
  const toggleFfBtn = document.getElementById('toggle-ff-btn');
  const toggleShareBtn = document.getElementById('toggle-share-btn');
  const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn');
  const roomBody = document.querySelector('.room-body');
  const worldPosStatus = document.getElementById('world-pos-status');
  const emulatorIframe = document.getElementById('emulator-iframe');
  const usersList = document.getElementById('users-list');
  const linkPlayersList = document.getElementById('link-players-list');
  const onlineCountPill = document.getElementById('online-count-pill');
  const spectateSidebarSlot = document.getElementById('spectate-sidebar-slot');
  const spectatePanel = document.getElementById('spectate-panel');
  const spectateTargetName = document.getElementById('spectate-target-name');
  const toggleSplitSpectateBtn = document.getElementById('toggle-split-spectate-btn');
  const spectateVideo = document.getElementById('spectate-video');
  const spectateImg = document.getElementById('spectate-img');
  const spectateWaiting = document.getElementById('spectate-waiting');
  const stopSpectateBtn = document.getElementById('stop-spectate-btn');
  const chatMessages = document.getElementById('chat-messages');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  const toastContainer = document.getElementById('toast-container');

  // App state
  let currentUser = null;
  let authMode = 'login';
  let selectedRomFile = null;
  let currentRoom = null;
  let worldSyncEnabled = true;
  let fastForwardEnabled = false;
  let sharingScreen = true;
  let spectatorCount = 0;
  let spectatingTargetId = null;
  let splitSpectate = false;
  let watcherPc = null;
  let rtcFallbackEnabled = false;
  let frameInterval = null;
  let pendingWorldSnapshot = [];
  let pendingCalibratedHint = null;
  let myLastPos = null;
  const remotePosCache = new Map();

  function renderWorldStatus() {
    if (!worldPosStatus || !myLastPos) return;
    let text = `🌍 Bạn: Map ${myLastPos.mapGroup}:${myLastPos.mapNum} (${myLastPos.x}, ${myLastPos.y})`;
    for (const r of remotePosCache.values()) {
      const p = r.pos;
      const same = p.mapGroup === myLastPos.mapGroup && p.mapNum === myLastPos.mapNum;
      text += ` · ${r.name}: ${same ? '' : 'Map ' + p.mapGroup + ':' + p.mapNum + ' '}(${p.x}, ${p.y})${same ? ' ✅' : ''}`;
    }
    worldPosStatus.textContent = text;
  }

  const CORE_OPTIONS = {
    gba: [
      { value: 'mgba', label: 'mGBA (Khuyên dùng cho GBA)' },
      { value: 'vba_next', label: 'VBA Next' },
    ],
    nds: [
      { value: 'desmume', label: 'DeSmuME (Không cần BIOS)' },
      { value: 'desmume2015', label: 'DeSmuME 2015 (Nhẹ hơn)' },
      { value: 'melonds', label: 'melonDS' },
    ],
    gbc: [{ value: 'gambatte', label: 'Gambatte (GBC)' }],
    gb: [{ value: 'gambatte', label: 'Gambatte (GB)' }],
  };

  // ---------- Helpers ----------

  function showToast(text, type = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = text;
    toastContainer.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3500);
  }

  function getPlayerName() {
    return currentUser ? currentUser.username : 'Trainer';
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return `${mb.toFixed(1)} MB`;
    return `${(bytes / 1024).toFixed(0)} KB`;
  }

  function formatTime(ts) {
    const d = new Date(ts || Date.now());
    return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateCoreOptions(sys) {
    const opts = CORE_OPTIONS[sys] || CORE_OPTIONS.gba;
    coreSelect.innerHTML = opts
      .map((o) => `<option value="${o.value}">${o.label}</option>`)
      .join('');
  }

  // ---------- Auth Flow ----------

  function setAuthError(msg) {
    if (!msg) {
      authErrorMsg.textContent = '';
      authErrorMsg.classList.add('hidden');
    } else {
      authErrorMsg.textContent = msg;
      authErrorMsg.classList.remove('hidden');
    }
  }

  function switchAuthTab(mode) {
    authMode = mode;
    setAuthError('');
    const isReg = mode === 'register';
    authTabLogin.classList.toggle('active', !isReg);
    authTabRegister.classList.toggle('active', isReg);
    authConfirmWrap.classList.toggle('hidden', !isReg);
    authConfirmInput.required = isReg;
    authSubmitBtn.textContent = isReg ? 'Tạo tài khoản' : 'Đăng nhập';
  }

  function showAuthView() {
    currentUser = null;
    roomView.classList.add('hidden');
    lobbyView.classList.add('hidden');
    authView.classList.remove('hidden');
    setAuthError('');
  }

  function onAuthenticated(user) {
    currentUser = user;
    const isAdmin = Boolean(user && user.isAdmin);
    currentUsernameLabel.textContent = user.username;
    if (trainerCardName) trainerCardName.textContent = user.username;
    if (trainerCardRole) trainerCardRole.textContent = isAdmin ? '👑 Quản trị viên (Admin)' : '🎒 Trainer';
    if (adminBadge) adminBadge.classList.toggle('hidden', !isAdmin);
    if (createRoomCard) createRoomCard.classList.toggle('hidden', !isAdmin);
    authView.classList.add('hidden');
    lobbyView.classList.remove('hidden');
    loadRooms();
    const urlRoom = new URLSearchParams(window.location.search).get('room');
    if (urlRoom) {
      enterRoom(urlRoom);
    }
  }

  authTabLogin.addEventListener('click', () => switchAuthTab('login'));
  authTabRegister.addEventListener('click', () => switchAuthTab('register'));
  if (toggleAuthPassBtn && authPasswordInput) {
    toggleAuthPassBtn.addEventListener('click', () => {
      const hidden = authPasswordInput.type === 'password';
      authPasswordInput.type = hidden ? 'text' : 'password';
      toggleAuthPassBtn.textContent = hidden ? '🙈' : '👁️';
    });
  }

  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    setAuthError('');
    const username = authUsernameInput.value.trim();
    const password = authPasswordInput.value;

    if (authMode === 'register' && password !== authConfirmInput.value) {
      setAuthError('Mật khẩu nhập lại không khớp!');
      return;
    }

    authSubmitBtn.disabled = true;
    try {
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Đăng nhập thất bại');
        return;
      }

      // Reconnect Socket.IO so handshake includes the new session cookie
      socket.disconnect();
      socket.connect();

      authPasswordInput.value = '';
      authConfirmInput.value = '';
      showToast(
        authMode === 'register'
          ? `Chào mừng ${data.user.username}! Tài khoản đã sẵn sàng.`
          : `Đăng nhập thành công (${data.user.username})!`,
        'success'
      );
      onAuthenticated(data.user);
    } catch (_) {
      setAuthError('Lỗi kết nối tới server.');
    } finally {
      authSubmitBtn.disabled = false;
    }
  });

  logoutBtn.addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (_) {}
    socket.disconnect();
    showToast('Đã đăng xuất.', 'info');
    showAuthView();
  });

  systemSelect.addEventListener('change', () => updateCoreOptions(systemSelect.value));
  updateCoreOptions(systemSelect.value);

  // ---------- ROM Picker & Drag-Drop ----------

  function handleSelectedFile(file) {
    if (!file) return;
    selectedRomFile = file;
    selectedFileLabel.textContent = `${file.name} (${formatBytes(file.size)})`;

    const lower = file.name.toLowerCase();
    if (lower.endsWith('.nds')) {
      systemSelect.value = 'nds';
      updateCoreOptions('nds');
    } else if (lower.endsWith('.gba')) {
      systemSelect.value = 'gba';
      updateCoreOptions('gba');
    } else if (lower.endsWith('.gbc')) {
      systemSelect.value = 'gbc';
      updateCoreOptions('gbc');
    } else if (lower.endsWith('.gb')) {
      systemSelect.value = 'gb';
      updateCoreOptions('gb');
    }

    if (!roomNameInput.value.trim()) {
      roomNameInput.value = file.name.replace(/\.[^.]+$/, '');
    }
  }

  dropZone.addEventListener('click', () => romFileInput.click());
  romFileInput.addEventListener('change', (e) => handleSelectedFile(e.target.files[0]));
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    if (e.dataTransfer.files[0]) handleSelectedFile(e.dataTransfer.files[0]);
  });

  if (romUrlInput) {
    romUrlInput.addEventListener('input', () => {
      const val = romUrlInput.value.trim();
      if (!val) return;
      const clean = val.split('?')[0].toLowerCase();
      if (clean.endsWith('.nds')) {
        systemSelect.value = 'nds';
        updateCoreOptions('nds');
      } else if (clean.endsWith('.gba')) {
        systemSelect.value = 'gba';
        updateCoreOptions('gba');
      } else if (clean.endsWith('.gbc')) {
        systemSelect.value = 'gbc';
        updateCoreOptions('gbc');
      } else if (clean.endsWith('.gb')) {
        systemSelect.value = 'gb';
        updateCoreOptions('gb');
      }
      if (!roomNameInput.value.trim()) {
        try {
          const fname = decodeURIComponent(val.split('?')[0].split('/').pop() || '');
          if (fname) roomNameInput.value = fname.replace(/\.[^.]+$/, '');
        } catch (_) {}
      }
    });
  }

  // ---------- Create Room ----------

  createRoomForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const romUrl = romUrlInput ? romUrlInput.value.trim() : '';
    if (!selectedRomFile && !romUrl) {
      showToast('Hãy chọn file ROM hoặc dán link tải ROM trước!', 'error');
      return;
    }

    const formData = new FormData();
    if (selectedRomFile) {
      formData.append('rom', selectedRomFile);
    } else {
      formData.append('romUrl', romUrl);
    }
    formData.append('name', roomNameInput.value.trim());
    formData.append('system', systemSelect.value);
    formData.append('core', coreSelect.value);
    formData.append('createdBy', getPlayerName());

    createRoomBtn.disabled = true;
    uploadProgressWrap.classList.remove('hidden');
    uploadProgressFill.style.width = '0%';
    uploadProgressText.textContent = 'Đang tải lên 0%...';

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/rooms');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.round((ev.loaded / ev.total) * 100);
        uploadProgressFill.style.width = `${pct}%`;
        uploadProgressText.textContent = `Đang tải lên ${pct}% (${formatBytes(ev.loaded)} / ${formatBytes(ev.total)})`;
      }
    };

    xhr.onload = () => {
      createRoomBtn.disabled = false;
      uploadProgressWrap.classList.add('hidden');
      if (xhr.status >= 200 && xhr.status < 300) {
        const room = JSON.parse(xhr.responseText);
        showToast(`Đã tạo phòng ${room.name} (${room.id})!`, 'success');
        selectedRomFile = null;
        romFileInput.value = '';
        if (romUrlInput) romUrlInput.value = '';
        selectedFileLabel.textContent = 'Chưa chọn file (tối đa 512MB)';
        roomNameInput.value = '';
        enterRoom(room.id);
      } else {
        let msg = 'Lỗi tạo phòng';
        try { msg = JSON.parse(xhr.responseText).error || msg; } catch (_) {}
        showToast(msg, 'error');
      }
    };

    xhr.onerror = () => {
      createRoomBtn.disabled = false;
      uploadProgressWrap.classList.add('hidden');
      showToast('Mất kết nối tới server khi upload ROM.', 'error');
    };

    xhr.send(formData);
  });

  // ---------- Rooms List ----------
  let allRoomsCache = [];
  let activeSystemFilter = 'all';

  function renderRoomsList() {
    const isAdmin = Boolean(currentUser && currentUser.isAdmin);
    const query = roomSearchInput ? roomSearchInput.value.trim().toLowerCase() : '';

    if (!Array.isArray(allRoomsCache) || allRoomsCache.length === 0) {
      roomsList.innerHTML = isAdmin
        ? `<div class="empty-state">Chưa có phòng nào. Hãy upload một file ROM bên trái để bắt đầu!</div>`
        : `<div class="empty-state">Chưa có phòng nào. Hãy đợi Admin (nqbu) thêm ROM game nhé!</div>`;
      return;
    }

    const filtered = allRoomsCache.filter((r) => {
      const sys = (r.system || 'gba').toLowerCase();
      if (activeSystemFilter !== 'all') {
        if (activeSystemFilter === 'gb') {
          if (sys !== 'gb' && sys !== 'gbc') return false;
        } else if (sys !== activeSystemFilter) {
          return false;
        }
      }
      if (query) {
        const hay = `${r.name || ''} ${r.id || ''} ${r.romOriginalName || ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      roomsList.innerHTML = `<div class="empty-state">Không tìm thấy phòng phù hợp với bộ lọc hiện tại.</div>`;
      return;
    }

    roomsList.innerHTML = filtered
      .map((r) => {
        const badgeCls = `badge-${r.system || 'gba'}`;
        const deleteBtn = isAdmin
          ? `<button class="btn btn-danger btn-sm" data-delete="${escapeHtml(r.id)}" title="Xóa phòng">🗑</button>`
          : '';
        return `
          <div class="room-item" data-system="${escapeHtml(r.system || 'gba')}">
            <div class="room-banner">
              <span class="badge ${badgeCls}">${escapeHtml(r.system)}</span>
              <span class="room-online-pill"><span class="online-dot"></span>${r.onlineCount || 0} đang chơi</span>
            </div>
            <div class="room-item-info">
              <div class="room-item-title">${escapeHtml(r.name)}</div>
              <div class="room-item-meta">
                <span>Mã: <strong>${escapeHtml(r.id)}</strong></span>
                <span>${r.romSize ? formatBytes(r.romSize) : 'Link ROM'}</span>
              </div>
            </div>
            <div class="room-item-actions">
              <button class="btn btn-primary btn-sm room-play-btn" data-enter="${escapeHtml(r.id)}">▶ Chơi ngay</button>
              <button class="btn btn-ghost btn-sm" data-copy="${escapeHtml(r.id)}" title="Copy link mời">📋</button>
              ${deleteBtn}
            </div>
          </div>
        `;
      })
      .join('');

    roomsList.querySelectorAll('[data-enter]').forEach((btn) => {
      btn.addEventListener('click', () => enterRoom(btn.dataset.enter));
    });
    roomsList.querySelectorAll('[data-copy]').forEach((btn) => {
      btn.addEventListener('click', () => copyInviteLink(btn.dataset.copy));
    });
    roomsList.querySelectorAll('[data-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm(`Xóa phòng ${btn.dataset.delete} và toàn bộ file ROM/Save của phòng này?`)) return;
        const delRes = await fetch(`/api/rooms/${btn.dataset.delete}`, { method: 'DELETE' });
        if (delRes.ok) {
          showToast('Đã xóa phòng.', 'success');
          loadRooms();
        }
      });
    });
  }

  async function loadRooms() {
    try {
      const res = await fetch('/api/rooms');
      const list = await res.json();
      allRoomsCache = Array.isArray(list) ? list : [];
      if (heroRoomsCount) heroRoomsCount.textContent = allRoomsCache.length;
      if (heroOnlineCount) {
        const totalOnline = allRoomsCache.reduce((sum, r) => sum + (Number(r.onlineCount) || 0), 0);
        heroOnlineCount.textContent = totalOnline;
      }
      renderRoomsList();
    } catch (err) {
      roomsList.innerHTML = `<div class="empty-state">Không tải được danh sách phòng.</div>`;
    }
  }

  if (systemFilterPills) {
    systemFilterPills.querySelectorAll('.filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSystemFilter = btn.dataset.filter || 'all';
        systemFilterPills.querySelectorAll('.filter-pill').forEach((b) => b.classList.toggle('active', b === btn));
        renderRoomsList();
      });
    });
  }

  if (roomSearchInput) {
    roomSearchInput.addEventListener('input', renderRoomsList);
  }

  refreshRoomsBtn.addEventListener('click', loadRooms);

  joinCodeBtn.addEventListener('click', () => {
    const code = joinCodeInput.value.trim().toUpperCase();
    if (!code) return showToast('Nhập mã phòng trước nhé!', 'error');
    enterRoom(code);
  });
  joinCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinCodeBtn.click();
  });

  function copyInviteLink(roomId) {
    const url = `${window.location.origin}/?room=${encodeURIComponent(roomId)}`;
    navigator.clipboard
      .writeText(url)
      .then(() => showToast(`Đã copy link mời phòng ${roomId}!`, 'success'))
      .catch(() => showToast(`Mã phòng: ${roomId}`, 'info'));
  }

  // ---------- Enter & Leave Room ----------

  async function enterRoom(roomId) {
    const id = String(roomId || '').trim().toUpperCase();
    const res = await fetch(`/api/rooms/${encodeURIComponent(id)}`);
    if (!res.ok) {
      showToast('Không tìm thấy phòng với mã này!', 'error');
      return;
    }
    const room = await res.json();
    currentRoom = room;

    const playerName = getPlayerName();
    history.replaceState(null, '', `/?room=${encodeURIComponent(room.id)}`);

    roomTitle.textContent = room.name;
    roomCodeLabel.textContent = room.id;
    roomSystemBadge.textContent = (room.system || 'gba').toUpperCase();
    roomSystemBadge.className = `badge badge-${room.system || 'gba'}`;

    chatMessages.innerHTML = '';
    stopSpectating();

    lobbyView.classList.add('hidden');
    roomView.classList.remove('hidden');

    // Load isolated EmulatorJS iframe
    const qs = new URLSearchParams({
      roomId: room.id,
      system: room.system || 'gba',
      core: room.core || 'mgba',
      romName: room.romOriginalName || 'pokemon',
      playerName,
      gameCode: room.gameCode || '',
      ptrs: Array.isArray(room.ptrCandidates) ? room.ptrCandidates.join(',') : '',
      hintMode: room.calibratedHint?.mode || '',
      hintAddr: room.calibratedHint?.addr ? String(room.calibratedHint.addr) : '',
    });
    pendingCalibratedHint = room.calibratedHint || null;
    if (worldPosStatus) {
      worldPosStatus.textContent =
        room.system === 'gba'
          ? '🌍 Đang chờ vào bản đồ...'
          : '🌍 NDS (Đồng bộ vị trí chỉ hỗ trợ GBA)';
    }
    emulatorIframe.src = `/emulator-frame.html?${qs.toString()}`;

    socket.emit('join_room', { roomId: room.id, playerName });
    startFrameCaptureLoop();
  }

  function leaveRoom() {
    stopFrameCaptureLoop();
    stopSpectating();
    emulatorIframe.src = 'about:blank';
    currentRoom = null;
    history.replaceState(null, '', '/');
    roomView.classList.add('hidden');
    lobbyView.classList.remove('hidden');
    // Reconnect socket cleanly to drop room state
    socket.disconnect();
    socket.connect();
    loadRooms();
  }

  leaveRoomBtn.addEventListener('click', () => {
    if (confirm('Rời phòng chơi? (Nhớ Save trong game trước khi thoát nhé!)')) {
      leaveRoom();
    }
  });

  copyInviteBtn.addEventListener('click', () => {
    if (currentRoom) copyInviteLink(currentRoom.id);
  });

  // ---------- Sidebar Tabs ----------
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  // ---------- Emulator Iframe Messages ----------

  window.addEventListener('message', async (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'emulator_ready') {
      showToast('Game đã sẵn sàng! Chúc bạn chơi vui vẻ.', 'success');
      if (pendingCalibratedHint && emulatorIframe.contentWindow) {
        emulatorIframe.contentWindow.postMessage(
          { type: 'calibrated_hint', hint: pendingCalibratedHint },
          '*'
        );
      }
      if (pendingWorldSnapshot.length > 0 && emulatorIframe.contentWindow) {
        emulatorIframe.contentWindow.postMessage(
          { type: 'world_snapshot', players: pendingWorldSnapshot },
          '*'
        );
      }
    }

    if (msg.type === 'world_sync_calibrated') {
      showToast(`🌍 Đã kết nối thế giới chung (${msg.profile})!`, 'success');
      if (msg.hint) {
        socket.emit('world_calibrated', msg.hint);
      }
    }

    if (msg.type === 'local_pos' && msg.pos) {
      socket.emit('player_pos', msg.pos);
      myLastPos = msg.pos;
      renderWorldStatus();
    }

    if (msg.type === 'frame_data' && msg.image && sharingScreen && spectatorCount > 0) {
      socket.emit('screen_frame', { image: msg.image });
    }

    if (msg.type === 'rtc_signal_out' && msg.to && msg.signal) {
      socket.emit('rtc_signal', { to: msg.to, signal: msg.signal });
    }

    if (msg.type === 'ff_state') {
      fastForwardEnabled = Boolean(msg.enabled);
      if (toggleFfBtn) {
        toggleFfBtn.classList.toggle('active', fastForwardEnabled);
        toggleFfBtn.textContent = fastForwardEnabled ? '⚡ x2: Bật' : '⚡ x2: Tắt';
      }
    }

    if (msg.type === 'rtc_unsupported') {
      rtcFallbackEnabled = true;
    }
  });

  // ---------- Spectate & Screen Share ----------

  if (toggleFfBtn) {
    toggleFfBtn.addEventListener('click', () => {
      if (emulatorIframe.contentWindow) {
        emulatorIframe.contentWindow.postMessage({ type: 'toggle_fast_forward' }, '*');
      }
    });
  }

  toggleWorldBtn.addEventListener('click', () => {
    worldSyncEnabled = !worldSyncEnabled;
    toggleWorldBtn.classList.toggle('active', worldSyncEnabled);
    toggleWorldBtn.textContent = worldSyncEnabled
      ? '🌍 Thế giới chung: Bật'
      : '🌍 Thế giới chung: Tắt';
    if (emulatorIframe.contentWindow) {
      emulatorIframe.contentWindow.postMessage(
        { type: 'toggle_world_sync', enabled: worldSyncEnabled },
        '*'
      );
    }
  });

  toggleShareBtn.addEventListener('click', () => {
    sharingScreen = !sharingScreen;
    toggleShareBtn.classList.toggle('active', sharingScreen);
    toggleShareBtn.textContent = sharingScreen
      ? '📺 Chia sẻ màn hình: Bật'
      : '📺 Chia sẻ màn hình: Tắt';
    socket.emit('toggle_screen_share', { enabled: sharingScreen });
    if (!sharingScreen && emulatorIframe.contentWindow) {
      emulatorIframe.contentWindow.postMessage({ type: 'rtc_stop_all' }, '*');
    }
  });

  if (toggleSidebarBtn && roomBody) {
    toggleSidebarBtn.addEventListener('click', () => {
      const wide = roomBody.classList.toggle('wide-mode');
      toggleSidebarBtn.classList.toggle('active', wide);
      toggleSidebarBtn.textContent = wide ? '💬 Hiện Chat' : '🖥️ Mở rộng';
    });
  }

  function startFrameCaptureLoop() {
    stopFrameCaptureLoop();
    // Fallback JPEG capture when WebRTC canvas.captureStream or P2P NAT fails
    frameInterval = setInterval(() => {
      if (rtcFallbackEnabled && sharingScreen && spectatorCount > 0 && emulatorIframe.contentWindow) {
        emulatorIframe.contentWindow.postMessage({ type: 'capture_frame' }, '*');
      }
    }, 400);
  }

  function stopFrameCaptureLoop() {
    if (frameInterval) {
      clearInterval(frameInterval);
      frameInterval = null;
    }
  }

  let rtcConnectTimer = null;

  function clearRtcConnectTimer() {
    if (rtcConnectTimer) {
      clearTimeout(rtcConnectTimer);
      rtcConnectTimer = null;
    }
  }

  function closeWatcherPc(keepTimer = false) {
    if (!keepTimer) clearRtcConnectTimer();
    if (watcherPc) {
      try { watcherPc.close(); } catch (_) {}
      watcherPc = null;
    }
    if (spectateVideo) {
      spectateVideo.srcObject = null;
      spectateVideo.classList.remove('loaded');
    }
  }

  function setSplitSpectate(enabled) {
    splitSpectate = Boolean(enabled);
    if (!roomBody || !spectatePanel || !spectateSidebarSlot) return;
    const wasPlaying = spectateVideo && spectateVideo.srcObject;
    if (splitSpectate) {
      const sidebar = roomBody.querySelector('.sidebar');
      roomBody.insertBefore(spectatePanel, sidebar);
      roomBody.classList.add('split-spectate');
      spectatePanel.classList.add('split-mode');
      if (toggleSplitSpectateBtn) toggleSplitSpectateBtn.textContent = '◱ Thu gọn';
    } else {
      spectateSidebarSlot.appendChild(spectatePanel);
      roomBody.classList.remove('split-spectate');
      spectatePanel.classList.remove('split-mode');
      if (toggleSplitSpectateBtn) toggleSplitSpectateBtn.textContent = '◫ Song song';
    }
    if (wasPlaying) {
      spectateVideo.play().catch(() => {});
    }
  }

  if (toggleSplitSpectateBtn) {
    toggleSplitSpectateBtn.addEventListener('click', () => {
      setSplitSpectate(!splitSpectate);
    });
  }

  function startSpectating(user) {
    closeWatcherPc();
    spectatingTargetId = user.socketId;
    spectateTargetName.textContent = user.playerName;
    spectateImg.classList.remove('loaded');
    spectateWaiting.textContent = 'Đang kết nối luồng trực tiếp...';
    spectateWaiting.style.display = 'block';
    spectatePanel.classList.remove('hidden');
    socket.emit('spectate_start', { targetSocketId: user.socketId });
    rtcConnectTimer = setTimeout(() => {
      if (spectatingTargetId === user.socketId && !spectateVideo.classList.contains('loaded') && !spectateImg.classList.contains('loaded')) {
        socket.emit('rtc_fallback_start', { targetSocketId: user.socketId });
      }
    }, 4500);
  }

  function stopSpectating() {
    closeWatcherPc();
    setSplitSpectate(false);
    if (spectatingTargetId) {
      socket.emit('spectate_stop');
      spectatingTargetId = null;
    }
    spectatePanel.classList.add('hidden');
    spectateImg.removeAttribute('src');
    spectateImg.classList.remove('loaded');
  }

  stopSpectateBtn.addEventListener('click', stopSpectating);

  // ---------- Socket.IO Events ----------

  socket.on('room_users', (users) => {
    onlineCountPill.textContent = users.length;
    usersList.innerHTML = users
      .map((u) => {
        const isMe = u.socketId === socket.id;
        const watchBtn = isMe
          ? `<span class="small muted">Bạn${u.spectatorCount > 0 ? ` (${u.spectatorCount} đang xem)` : ''}</span>`
          : u.sharingScreen
            ? `<button class="btn btn-secondary btn-xs" data-watch="${u.socketId}">${
                spectatingTargetId === u.socketId ? 'Đang xem' : '👀 Xem'
              }</button>`
            : `<span class="small muted">Tắt chia sẻ</span>`;

        const mapTag = u.pos
          ? `<span class="small muted" style="margin-left:6px;">[Map ${u.pos.mapGroup}:${u.pos.mapNum}]</span>`
          : '';
        return `
          <div class="user-row">
            <div class="user-name"><span class="online-dot"></span>${escapeHtml(u.playerName)}${mapTag}</div>
            <div>${watchBtn}</div>
          </div>
        `;
      })
      .join('');

    usersList.querySelectorAll('[data-watch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = users.find((x) => x.socketId === btn.dataset.watch);
        if (target) startSpectating(target);
      });
    });

    // Populate Phase 2 PvP/Trade opponents preview
    const others = users.filter((u) => u.socketId !== socket.id);
    if (others.length === 0) {
      linkPlayersList.innerHTML = `<div class="small muted">Chưa có bạn bè nào khác trong phòng. Copy mã phòng để mời bạn bè vào!</div>`;
    } else {
      linkPlayersList.innerHTML = others
        .map(
          (u) => `
          <div class="user-row">
            <div class="user-name"><span class="online-dot"></span>${escapeHtml(u.playerName)}</div>
            <div style="display:flex;gap:4px;">
              <button class="btn btn-ghost btn-xs" disabled title="Sẽ mở ở Giai đoạn 2">⚔️ PvP</button>
              <button class="btn btn-ghost btn-xs" disabled title="Sẽ mở ở Giai đoạn 2">🔄 Trade</button>
            </div>
          </div>
        `
        )
        .join('');
    }
  });

  socket.on('spectator_count', ({ count }) => {
    spectatorCount = count || 0;
  });

  socket.on('rtc_watcher_joined', ({ watcherId }) => {
    if (sharingScreen && watcherId && emulatorIframe.contentWindow) {
      emulatorIframe.contentWindow.postMessage({ type: 'rtc_watcher_joined', watcherId }, '*');
    }
  });

  socket.on('rtc_watcher_left', ({ watcherId }) => {
    if (watcherId && emulatorIframe.contentWindow) {
      emulatorIframe.contentWindow.postMessage({ type: 'rtc_watcher_left', watcherId }, '*');
    }
  });

  socket.on('rtc_fallback_enable', () => {
    rtcFallbackEnabled = true;
    startFrameCaptureLoop();
  });

  socket.on('rtc_signal', async ({ from, signal }) => {
    if (!from || !signal) return;
    if (signal.sdp && signal.sdp.type === 'offer') {
      if (from !== spectatingTargetId) return;
      closeWatcherPc(true);
      try {
        watcherPc = new RTCPeerConnection({
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun.cloudflare.com:3478' },
          ],
        });
        watcherPc.ontrack = (e) => {
          if (e.streams && e.streams[0]) {
            spectateVideo.srcObject = e.streams[0];
            spectateVideo.onloadeddata = () => {
              if (spectateVideo.videoWidth > 0) {
                clearRtcConnectTimer();
                spectateVideo.classList.add('loaded');
                spectateImg.classList.remove('loaded');
                spectateWaiting.style.display = 'none';
              }
            };
            spectateVideo.play().catch(() => {});
          }
        };
        watcherPc.oniceconnectionstatechange = () => {
          if (!watcherPc) return;
          if (watcherPc.iceConnectionState === 'failed' || watcherPc.iceConnectionState === 'disconnected') {
            if (spectatingTargetId === from) {
              socket.emit('rtc_fallback_start', { targetSocketId: from });
            }
          }
        };
        watcherPc.onicecandidate = (e) => {
          if (e.candidate) {
            socket.emit('rtc_signal', {
              to: from,
              signal: { candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate },
            });
          }
        };
        await watcherPc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        const answer = await watcherPc.createAnswer();
        await watcherPc.setLocalDescription(answer);
        socket.emit('rtc_signal', {
          to: from,
          signal: { sdp: watcherPc.localDescription.toJSON ? watcherPc.localDescription.toJSON() : watcherPc.localDescription },
        });
      } catch (_) {
        closeWatcherPc();
      }
      return;
    }

    if (signal.sdp && signal.sdp.type === 'answer') {
      if (emulatorIframe.contentWindow) {
        emulatorIframe.contentWindow.postMessage({ type: 'rtc_signal_in', from, signal }, '*');
      }
      return;
    }

    if (signal.candidate) {
      if (from === spectatingTargetId && watcherPc) {
        try {
          await watcherPc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } catch (_) {}
      } else if (emulatorIframe.contentWindow) {
        emulatorIframe.contentWindow.postMessage({ type: 'rtc_signal_in', from, signal }, '*');
      }
    }
  });

  socket.on('spectate_frame', ({ fromSocketId, image }) => {
    if (fromSocketId !== spectatingTargetId) return;
    spectateImg.src = image;
    spectateImg.classList.add('loaded');
    spectateWaiting.style.display = 'none';
  });

  socket.on('spectate_ended', ({ targetSocketId }) => {
    if (targetSocketId === spectatingTargetId) {
      showToast('Người bạn đang xem đã rời phòng.', 'info');
      stopSpectating();
    }
  });

  function appendChatMessage(msg) {
    const el = document.createElement('div');
    if (msg.type === 'system') {
      el.className = 'chat-msg system';
      el.textContent = `${msg.text} (${formatTime(msg.timestamp)})`;
    } else {
      el.className = 'chat-msg';
      el.innerHTML = `
        <span class="time">${formatTime(msg.timestamp)}</span>
        <span class="author">${escapeHtml(msg.playerName)}</span>
        <span>${escapeHtml(msg.text)}</span>
      `;
    }
    chatMessages.appendChild(el);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  socket.on('chat_history', (list) => {
    chatMessages.innerHTML = '';
    (list || []).forEach(appendChatMessage);
  });

  socket.on('chat_message', (msg) => {
    appendChatMessage(msg);
    if (msg.type === 'user' && msg.socketId && emulatorIframe.contentWindow) {
      emulatorIframe.contentWindow.postMessage(
        { type: 'remote_chat', socketId: msg.socketId, text: msg.text },
        '*'
      );
    }
  });

  socket.on('world_calibrated_hint', (hint) => {
    pendingCalibratedHint = hint || null;
    if (emulatorIframe.contentWindow && hint) {
      emulatorIframe.contentWindow.postMessage({ type: 'calibrated_hint', hint }, '*');
    }
  });

  socket.on('world_snapshot', (players) => {
    pendingWorldSnapshot = Array.isArray(players) ? players : [];
    remotePosCache.clear();
    for (const p of pendingWorldSnapshot) {
      if (p && p.socketId && p.pos) remotePosCache.set(p.socketId, { name: p.playerName, pos: p.pos });
    }
    renderWorldStatus();
    if (emulatorIframe.contentWindow) {
      emulatorIframe.contentWindow.postMessage(
        { type: 'world_snapshot', players: pendingWorldSnapshot },
        '*'
      );
    }
  });

  socket.on('player_pos_update', (data) => {
    if (data && data.socketId && data.pos) {
      remotePosCache.set(data.socketId, { name: data.playerName, pos: data.pos });
      renderWorldStatus();
    }
    if (emulatorIframe.contentWindow) {
      emulatorIframe.contentWindow.postMessage({ type: 'remote_pos', ...data }, '*');
    }
  });

  socket.on('player_left_world', ({ socketId }) => {
    remotePosCache.delete(socketId);
    renderWorldStatus();
    if (emulatorIframe.contentWindow) {
      emulatorIframe.contentWindow.postMessage({ type: 'remote_left', socketId }, '*');
    }
  });

  socket.on('room_error', ({ message }) => {
    showToast(message || 'Lỗi phòng', 'error');
    leaveRoom();
  });

  socket.on('room_deleted', () => {
    showToast('Phòng này đã bị xóa.', 'error');
    leaveRoom();
  });

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text) return;
    socket.emit('chat_message', { text });
    chatInput.value = '';
  });

  // ---------- Initial Boot ----------
  (async () => {
    try {
      const res = await fetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        if (data && data.user) {
          onAuthenticated(data.user);
          return;
        }
      }
    } catch (_) {}
    showAuthView();
  })();
})();
