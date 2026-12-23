import { createFree4TalkClient } from './free4talk.js';
import {
  RACE_PRESETS,
  ROLE,
  createRotaRoomController,
  formatDuration,
} from './race.js';

const free4Talk = createFree4TalkClient();
const room = createRotaRoomController({ isEmbedded: free4Talk.isEmbedded });

const el = {
  myStatusPill: document.getElementById('my-status-pill'),
  raceHud: document.getElementById('race-hud'),
  raceBadge: document.getElementById('race-badge'),
  raceClock: document.getElementById('race-clock'),
  roomRacers: document.getElementById('room-racers'),
  muteBtn: document.getElementById('mute-btn'),
  raceBtn: document.getElementById('race-btn'),
  helpBtn: document.getElementById('help-btn'),
  canvas: document.getElementById('canvas'),
  loaderOverlay: document.getElementById('loader-overlay'),
  loaderStatus: document.getElementById('loader-status'),
  progressFill: document.getElementById('progress-fill'),
  winnerBanner: document.getElementById('winner-banner'),
  raceDialog: document.getElementById('race-dialog'),
  helpDialog: document.getElementById('help-dialog'),
  standingsList: document.getElementById('standings-list'),
  raceForm: document.getElementById('race-form'),
  raceLockNote: document.getElementById('race-lock-note'),
  racePresetSelect: document.getElementById('race-preset-select'),
  raceWarpCheck: document.getElementById('race-warp-check'),
  cohostSection: document.getElementById('cohost-section'),
  cohostList: document.getElementById('cohost-list'),
  startRaceBtn: document.getElementById('start-race-btn'),
  stopRaceBtn: document.getElementById('stop-race-btn'),
  liveAnnouncer: document.getElementById('live-announcer'),
};

// Track Web Audio contexts created by Godot WASM so MINIMIZED and Mute silence immediately
const trackedAudioContexts = [];
function wrapAudioConstructor(Ctor) {
  if (!Ctor || Ctor.__f4tWrapped) return Ctor;
  const Wrapped = function WrappedAudioContext(...args) {
    const ctx = new Ctor(...args);
    trackedAudioContexts.push(ctx);
    if (isEffectivelyMuted() && typeof ctx.suspend === 'function') {
      ctx.suspend().catch(() => {});
    }
    return ctx;
  };
  Wrapped.prototype = Ctor.prototype;
  Wrapped.__f4tWrapped = true;
  return Wrapped;
}

if (window.AudioContext) {
  window.AudioContext = wrapAudioConstructor(window.AudioContext);
}
if (window.webkitAudioContext) {
  window.webkitAudioContext = wrapAudioConstructor(window.webkitAudioContext);
}

let userMuted = true;
let systemMuted = false;

function isEffectivelyMuted() {
  return userMuted || systemMuted;
}

function syncWebAudioState() {
  const muted = isEffectivelyMuted();
  for (let i = 0; i < trackedAudioContexts.length; i += 1) {
    const ctx = trackedAudioContexts[i];
    if (!ctx) continue;
    if (muted && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    } else if (!muted && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }
}

function updateMuteUi() {
  const muted = isEffectivelyMuted();
  el.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
  if (systemMuted) {
    el.muteBtn.textContent = 'Minimized';
  } else {
    el.muteBtn.textContent = userMuted ? 'Sound: Off' : 'Sound: On';
  }
}

// Godot <-> Free4Talk JS Bridge read by src/autoload/Free4TalkBridge.gd
const godotCommandQueue = [];
window.__f4tRota = {
  isMuted: () => isEffectivelyMuted(),
  consumeCommand: () =>
    godotCommandQueue.length > 0 ? String(godotCommandQueue.shift()) : '',
  onGameState: (payload) => {
    room.updateLocalGameState(payload, Date.now());
    flushRoomOutbox();
    renderRoomHud();
  },
};

function focusCanvas() {
  if (!el.raceDialog.open && !el.helpDialog.open) {
    window.requestAnimationFrame(() => el.canvas.focus());
  }
}

// Cached Free4Talk iframe containers so avatars/names never reload or flicker
const stripChipMap = new Map();
let lastOrderSig = '';
let lastAnnouncement = '';

function announce(text) {
  if (!text || text === lastAnnouncement) return;
  lastAnnouncement = text;
  el.liveAnnouncer.textContent = text;
}

function createAvatarNode(id, size = '20px') {
  if (free4Talk.isEmbedded) {
    return free4Talk.createClientIframe('avatar', id, {
      width: size,
      height: size,
    });
  }
  const span = document.createElement('span');
  span.textContent = '★';
  return span;
}

function createNameNode(id, width = '86px', fontSize = '12px') {
  if (free4Talk.isEmbedded) {
    return free4Talk.createClientIframe('name', id, {
      color: '#f8fafc',
      fontFamily: "Inter, 'Segoe UI', system-ui, sans-serif",
      fontSize,
      fontWeight: '600',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      width,
      height: '18px',
    });
  }
  const span = document.createElement('span');
  const meId = room.getState().me.id;
  span.textContent = id === meId ? 'You (Local)' : String(id).slice(0, 12);
  return span;
}

function flushRoomOutbox() {
  const state = room.getState();
  const cmds = room.drainGodotCommands();
  for (let i = 0; i < cmds.length; i += 1) {
    godotCommandQueue.push(cmds[i]);
  }

  const outbound = room.drainOutbox();
  if (!free4Talk.isEmbedded || outbound.length === 0) return;
  const others = state.participants
    .map((p) => p.id)
    .filter((id) => id && id !== state.me.id);

  for (let i = 0; i < outbound.length; i += 1) {
    const msg = outbound[i];
    const serialized = JSON.stringify(msg.payload);
    if (msg.to === 'ALL') {
      if (others.length > 0) {
        free4Talk.sendTcpMessage(others, serialized);
      }
    } else if (msg.to && msg.to !== state.me.id) {
      free4Talk.sendTcpMessage(msg.to, serialized);
    }
  }
}

function renderRoomHud() {
  const now = Date.now();
  room.tick(now);
  const state = room.getState();
  const ranked = room.getRankedPlayers();
  const meStat = ranked.find((r) => r.id === state.me.id);

  if (meStat) {
    el.myStatusPill.textContent = `${meStat.mapLabel} · 💎 ${meStat.gemCount}`;
  }

  if (state.race.active) {
    const preset = RACE_PRESETS[state.race.presetId] || RACE_PRESETS.target_5;
    el.raceHud.hidden = false;
    el.raceBadge.textContent = preset.label;
    const displaySec =
      preset.kind === 'timed'
        ? Math.max(0, Math.ceil((state.race.endsAt - now) / 1000))
        : Math.max(0, Math.floor((now - state.race.startedAt) / 1000));
    el.raceClock.textContent = formatDuration(displaySec);
  } else {
    el.raceHud.hidden = true;
  }

  if (state.race.active && state.race.winnerId) {
    const isMe = state.race.winnerId === state.me.id;
    const winTime = formatDuration(state.race.winnerTimeMs / 1000);
    el.winnerBanner.hidden = false;
    el.winnerBanner.textContent = isMe
      ? `🏆 You won the Room Race in ${winTime}!`
      : `🏆 Room Race won in ${winTime}! Check Standings.`;
    announce(el.winnerBanner.textContent);
  } else {
    el.winnerBanner.hidden = true;
  }

  // Update cached top strip chips
  const orderSig = ranked.map((r) => r.id).join('|');
  const orderChanged = orderSig !== lastOrderSig;
  lastOrderSig = orderSig;

  const activeSet = new Set(ranked.map((r) => r.id));
  stripChipMap.forEach((cached, pid) => {
    if (!activeSet.has(pid)) {
      cached.chip.remove();
      stripChipMap.delete(pid);
    }
  });

  for (let i = 0; i < ranked.length; i += 1) {
    const p = ranked[i];
    let cached = stripChipMap.get(p.id);
    if (!cached) {
      const chip = document.createElement('div');
      chip.className = 'racer-chip';
      const avWrap = document.createElement('span');
      avWrap.className = 'racer-avatar';
      avWrap.appendChild(createAvatarNode(p.id, '20px'));

      const nmWrap = document.createElement('span');
      nmWrap.className = 'racer-name';
      nmWrap.appendChild(createNameNode(p.id, '74px', '12px'));

      const statWrap = document.createElement('span');
      statWrap.className = 'racer-stat';

      chip.append(avWrap, nmWrap, statWrap);
      cached = { chip, statWrap };
      stripChipMap.set(p.id, cached);
      el.roomRacers.appendChild(chip);
    } else if (orderChanged) {
      el.roomRacers.appendChild(cached.chip);
    }

    cached.chip.classList.toggle(
      'is-leader',
      i === 0 && (p.gemCount > 0 || state.race.active)
    );
    cached.statWrap.textContent = state.race.active
      ? `+${p.raceGems}💎 ${p.mapLabel}`
      : `${p.gemCount}💎 ${p.mapLabel}`;
  }
}

function populateRaceDialog() {
  const state = room.getState();
  const ranked = room.getRankedPlayers();
  const manager = room.canManageRoom();
  const ownerSelf = room.isOwner();

  el.standingsList.replaceChildren();
  for (let i = 0; i < ranked.length; i += 1) {
    const p = ranked[i];
    const li = document.createElement('li');
    li.className = 'standing-row';

    const left = document.createElement('div');
    left.className = 'standing-left';
    const rankSpan = document.createElement('span');
    rankSpan.className = 'standing-rank';
    rankSpan.textContent = `#${i + 1}`;

    const nameWrap = document.createElement('span');
    nameWrap.appendChild(createNameNode(p.id, '140px', '13px'));
    left.append(rankSpan, nameWrap);

    const meta = document.createElement('span');
    meta.className = 'standing-meta';
    const roleTag = p.isHost ? 'Host · ' : p.isCoHost ? 'Co-Host · ' : '';
    meta.textContent = state.race.active
      ? `${roleTag}+${p.raceGems}💎 · ${p.mapLabel}`
      : `${roleTag}${p.gemCount}💎 · ${p.mapLabel}`;

    li.append(left, meta);
    el.standingsList.appendChild(li);
  }

  el.raceLockNote.hidden = manager;
  el.racePresetSelect.value = state.race.presetId;
  el.racePresetSelect.disabled = !manager;
  el.raceWarpCheck.disabled = !manager;
  el.startRaceBtn.disabled = !manager;
  el.startRaceBtn.textContent = state.race.active
    ? 'Restart Room Race'
    : 'Start Room Race';
  el.stopRaceBtn.hidden = !(manager && state.race.active);

  const guests = state.participants.filter((p) => p.id !== state.ownerId);
  el.cohostSection.hidden = !ownerSelf || guests.length === 0;
  el.cohostList.replaceChildren();

  if (ownerSelf) {
    for (let i = 0; i < guests.length; i += 1) {
      const g = guests[i];
      const row = document.createElement('div');
      row.className = 'cohost-row';

      const nameWrap = document.createElement('span');
      nameWrap.appendChild(createNameNode(g.id, '160px', '13px'));

      const label = document.createElement('label');
      label.className = 'cohost-label';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = g.id;
      cb.checked = state.coOwners.includes(g.id);
      const txt = document.createElement('span');
      txt.textContent = 'Co-Host';
      label.append(cb, txt);

      row.append(nameWrap, label);
      el.cohostList.appendChild(row);
    }
  }
}

function attachLightDismissFallback(dialogEl) {
  if (!dialogEl) return;
  if ('closedBy' in window.HTMLDialogElement.prototype) return;
  dialogEl.addEventListener('click', (event) => {
    if (event.target !== dialogEl) return;
    const rect = dialogEl.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!inside) dialogEl.close();
  });
}

// UI Bindings
el.muteBtn.addEventListener('click', () => {
  userMuted = !userMuted;
  syncWebAudioState();
  updateMuteUi();
  focusCanvas();
});

el.raceBtn.addEventListener('click', () => {
  populateRaceDialog();
  el.raceDialog.showModal();
});

el.helpBtn.addEventListener('click', () => {
  el.helpDialog.showModal();
});

document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = btn.getAttribute('data-close-dialog');
    const dlg = id ? document.getElementById(id) : null;
    if (dlg && dlg.open) dlg.close();
  });
});

[el.raceDialog, el.helpDialog].forEach((dlg) => {
  attachLightDismissFallback(dlg);
  dlg.addEventListener('close', focusCanvas);
});

el.raceForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const meId = room.getState().me.id;
  if (room.isOwner()) {
    const checkedIds = Array.from(
      el.cohostList.querySelectorAll('input[type="checkbox"]:checked')
    ).map((cb) => cb.value);
    room.setCoOwners(meId, checkedIds);
  }
  room.startRace(
    meId,
    {
      presetId: el.racePresetSelect.value,
      warpOnStart: el.raceWarpCheck.checked,
    },
    Date.now()
  );
  flushRoomOutbox();
  renderRoomHud();
  el.raceDialog.close();
});

el.stopRaceBtn.addEventListener('click', () => {
  room.stopRace(room.getState().me.id);
  flushRoomOutbox();
  renderRoomHud();
  el.raceDialog.close();
});

// Free4Talk Lifecycle Events
window.addEventListener('free4talk:me', (event) => {
  const { data } = event.detail || {};
  room.setMe(data);
  renderRoomHud();
});

window.addEventListener('free4talk:participant-list', (event) => {
  const { data } = event.detail || {};
  room.setParticipantList(data);
  renderRoomHud();
});

window.addEventListener('free4talk:display-mode', (event) => {
  const { data } = event.detail || {};
  const mode = typeof data === 'string' ? data : '';
  room.getState().displayMode = mode;
  systemMuted = mode === 'MINIMIZED';
  syncWebAudioState();
  updateMuteUi();
});

window.addEventListener('free4talk:ready', (event) => {
  const { from } = event.detail || {};
  room.onPeerReady(from);
  flushRoomOutbox();
  renderRoomHud();
});

window.addEventListener('free4talk:message', (event) => {
  const { from, data } = event.detail || {};
  room.handleRemoteMessage(from, data, Date.now());
  flushRoomOutbox();
  renderRoomHud();
});

// Send READY immediately once listeners are registered (Integration-Protocol)
free4Talk.sendReady();
updateMuteUi();
renderRoomHud();

window.setInterval(() => {
  renderRoomHud();
}, 500);

// Boot Godot HTML5 Export Runner
async function launchGodotGame() {
  try {
    const cfgResp = await window.fetch('./game/rota-config.json');
    if (!cfgResp.ok) {
      throw new Error(`Missing rota-config.json (${cfgResp.status})`);
    }
    const config = await cfgResp.json();
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = './game/rota.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Failed to load game/rota.js'));
      document.head.appendChild(script);
    });

    if (typeof window.Engine !== 'function') {
      throw new Error('Godot Engine constructor unavailable');
    }

    const updateLoaderProgress = (current, total) => {
      if (total > 0) {
        const pct = Math.min(100, Math.round((current / total) * 100));
        el.progressFill.style.inlineSize = `${Math.max(8, pct)}%`;
        el.loaderStatus.textContent = `Loading ROTA engine & worlds... ${pct}%`;
      } else {
        el.loaderStatus.textContent = 'Initializing WebGL shaders...';
      }
    };

    const engine = new window.Engine({
      ...config,
      canvas: el.canvas,
      canvasResizePolicy: 0,
      focusCanvas: true,
      args: ['--main-pack', 'rota.pck'],
      onProgress: updateLoaderProgress,
    });

    const syncCanvasBackingSize = () => {
      const wrap = el.canvas.parentElement;
      if (!wrap) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(Math.floor(wrap.clientWidth * dpr), 320);
      const h = Math.max(Math.floor(wrap.clientHeight * dpr), 200);
      if (el.canvas.width !== w || el.canvas.height !== h) {
        el.canvas.width = w;
        el.canvas.height = h;
      }
    };

    const resizeObserver = new window.ResizeObserver(syncCanvasBackingSize);
    if (el.canvas.parentElement) {
      resizeObserver.observe(el.canvas.parentElement);
    }
    syncCanvasBackingSize();

    await Promise.all([
      engine.init('./game/rota'),
      engine.preloadFile('./game/rota.pck', 'rota.pck'),
    ]);
    await engine.start();

    el.loaderOverlay.hidden = true;
    syncWebAudioState();
    focusCanvas();
  } catch (err) {
    console.error('ROTA launch failure:', err);
    const msg =
      err && typeof err === 'object' && 'message' in err
        ? err.message
        : String(err);
    el.loaderStatus.textContent = `Failed to launch ROTA: ${msg}`;
  }
}

launchGodotGame();
