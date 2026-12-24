import { createFree4TalkClient } from './free4talk.js';
import {
  RACE_COURSES,
  ROLE,
  createRotaRoomController,
  formatDuration,
} from './race.js';

const free4Talk = createFree4TalkClient();
const room = createRotaRoomController({ isEmbedded: free4Talk.isEmbedded });

const CACHE_KEY = 'rota_f4t_cache_v1';

function readAppCache() {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeAppCache(next) {
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(next));
  } catch (_) {}
}

const appCache = readAppCache();

const el = {
  myStatusPill: document.getElementById('my-status-pill'),
  raceHud: document.getElementById('race-hud'),
  raceBadge: document.getElementById('race-badge'),
  raceClock: document.getElementById('race-clock'),
  muteBtn: document.getElementById('mute-btn'),
  muteVal: document.getElementById('mute-val'),
  ghostBtn: document.getElementById('ghost-btn'),
  ghostVal: document.getElementById('ghost-val'),
  touchBtn: document.getElementById('touch-btn'),
  touchVal: document.getElementById('touch-val'),
  panelToggleBtn: document.getElementById('panel-toggle-btn'),
  panelCloseBtn: document.getElementById('panel-close-btn'),
  helpBtn: document.getElementById('help-btn'),
  workspaceGrid: document.getElementById('workspace-grid'),
  canvas: document.getElementById('canvas'),
  loaderOverlay: document.getElementById('loader-overlay'),
  loaderStatus: document.getElementById('loader-status'),
  progressFill: document.getElementById('progress-fill'),
  countdownOverlay: document.getElementById('countdown-overlay'),
  countdownSub: document.getElementById('countdown-sub'),
  countdownNum: document.getElementById('countdown-num'),
  winnerBanner: document.getElementById('winner-banner'),
  stageNotice: document.getElementById('stage-notice'),
  onboardingTip: document.getElementById('onboarding-tip'),
  onboardingTipText: document.getElementById('onboarding-tip-text'),
  onboardingCloseBtn: document.getElementById('onboarding-close-btn'),
  toolbar: document.querySelector('.bar-actions[role="toolbar"]'),
  racePanel: document.getElementById('race-panel'),
  raceStatePill: document.getElementById('race-state-pill'),
  playerCountPill: document.getElementById('player-count-pill'),
  courseSelect: document.getElementById('course-select'),
  hostHint: document.getElementById('host-hint'),
  startRaceBtn: document.getElementById('start-race-btn'),
  readyBtn: document.getElementById('ready-btn'),
  stopRaceBtn: document.getElementById('stop-race-btn'),
  standingsList: document.getElementById('standings-list'),
  cohostSection: document.getElementById('cohost-section'),
  cohostList: document.getElementById('cohost-list'),
  helpDialog: document.getElementById('help-dialog'),
  liveAnnouncer: document.getElementById('live-announcer'),
};

// Track Web Audio contexts created by Godot WASM so MINIMIZED and Mute silence cleanly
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

function isLowPowerDevice() {
  const cores = Number(navigator.hardwareConcurrency || 0);
  const mem = Number(navigator.deviceMemory || 0);
  const coarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const ua = String(navigator.userAgent || '').toLowerCase();
  const mobileUa = /android|iphone|ipad|ipod|mobile/.test(ua);
  const saveData = Boolean(
    navigator.connection && navigator.connection.saveData,
  );
  return (
    mobileUa ||
    coarse ||
    saveData ||
    (cores > 0 && cores <= 4) ||
    (mem > 0 && mem <= 4)
  );
}

const lowPowerMode = isLowPowerDevice();

let userMuted = typeof appCache.userMuted === 'boolean' ? appCache.userMuted : false;
let systemMuted = false;
let showGhosts = typeof appCache.showGhosts === 'boolean' ? appCache.showGhosts : true;
let touchEnabled = typeof appCache.touchEnabled === 'boolean' ? appCache.touchEnabled : true;
let noticeTimer = null;

function persistPreferences() {
  appCache.userMuted = userMuted;
  appCache.showGhosts = showGhosts;
  appCache.touchEnabled = touchEnabled;
  writeAppCache(appCache);
}

function isCompactViewport() {
  return window.matchMedia('(max-width: 820px), (max-height: 540px)').matches;
}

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

function updateHeaderToggles() {
  const muted = isEffectivelyMuted();
  el.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
  el.muteBtn.classList.toggle('is-on', !muted);
  if (systemMuted) {
    el.muteVal.textContent = 'Min';
  } else {
    el.muteVal.textContent = userMuted ? 'Off' : 'On';
  }

  const state = room.getState();
  const sameStageGhosts = showGhosts
    ? room
        .getRemoteGhosts(Date.now())
        .filter((g) => g.m && g.m === state.localGame.csfn).length
    : 0;
  el.ghostBtn.setAttribute('aria-pressed', showGhosts ? 'true' : 'false');
  el.ghostBtn.classList.toggle('is-on', showGhosts);
  el.ghostVal.textContent = showGhosts
    ? sameStageGhosts > 0
      ? `On (${sameStageGhosts})`
      : 'On'
    : 'Off';

  el.touchBtn.setAttribute('aria-pressed', touchEnabled ? 'true' : 'false');
  el.touchBtn.classList.toggle('is-on', touchEnabled);
  el.touchVal.textContent = touchEnabled ? 'On' : 'Off';

  const collapsed = el.workspaceGrid.classList.contains('is-panel-collapsed');
  el.panelToggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  const count = state.participants.length;
  if (isCompactViewport()) {
    el.panelToggleBtn.textContent = collapsed
      ? `🏁 Race${count > 1 ? ` (${count})` : ''}`
      : '✕ Game';
  } else {
    el.panelToggleBtn.textContent = collapsed
      ? `Show Race${count > 1 ? ` (${count})` : ''}`
      : 'Hide Race';
  }
}

function showStageNotice(text) {
  if (!text) return;
  el.stageNotice.hidden = false;
  el.stageNotice.textContent = text;
  if (noticeTimer) window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => {
    el.stageNotice.hidden = true;
  }, 3200);
}

// Godot <-> Free4Talk JS Bridge read by src/autoload/Free4TalkBridge.gd
const godotCommandQueue = [];
let lastPoseSentAt = 0;
let lastPolledMuted = null;
let lastPolledGhostsFlag = null;
let lastPolledHadPeers = false;

window.__f4tRota = {
  isLowPowerDevice: () => lowPowerMode,
  getInitialTargetCsfn: () => room.getInitialHostTargetCsfn(),
  isMuted: () => isEffectivelyMuted(),
  showGhosts,
  isTouchEnabled: () => touchEnabled,
  onTouchChanged: (val) => {
    touchEnabled = Boolean(val);
    persistPreferences();
    updateHeaderToggles();
  },
  saveGodotOptions: (obj) => {
    appCache.godotOptions = obj;
    writeAppCache(appCache);
  },
  loadGodotOptionsJson: () =>
    appCache.godotOptions ? JSON.stringify(appCache.godotOptions) : '',
  saveGodotProgress: (obj) => {
    appCache.godotProgress = obj;
    writeAppCache(appCache);
  },
  loadGodotProgressJson: () =>
    appCache.godotProgress ? JSON.stringify(appCache.godotProgress) : '',
  consumeCommand: () =>
    godotCommandQueue.length > 0 ? String(godotCommandQueue.shift()) : '',
  pollTick: () => {
    const m = isEffectivelyMuted();
    const g = Boolean(showGhosts);
    const cmd =
      godotCommandQueue.length > 0 ? String(godotCommandQueue.shift()) : '';
    const ghosts = g ? room.getRemoteGhosts(Date.now()) : [];
    const hasPeers = ghosts.length > 0;
    if (
      cmd === '' &&
      m === lastPolledMuted &&
      g === lastPolledGhostsFlag &&
      !hasPeers &&
      !lastPolledHadPeers
    ) {
      return '';
    }
    lastPolledMuted = m;
    lastPolledGhostsFlag = g;
    lastPolledHadPeers = hasPeers;
    return JSON.stringify({ m, g, c: cmd, p: ghosts });
  },
  onGameState: (payload) => {
    room.updateLocalGameState(payload, Date.now());
    flushRoomOutbox();
    renderAll();
  },
  onLocalPose: (pose) => {
    const now = Date.now();
    if (!pose || (!pose.hb && now - lastPoseSentAt < 75)) return;
    lastPoseSentAt = now;
    room.updateLocalPose(pose, now);
    flushRoomOutbox();
  },
  getRemoteGhostsJson: () => {
    if (!showGhosts) return '';
    const ghosts = room.getRemoteGhosts(Date.now());
    if (ghosts.length === 0) return '';
    return JSON.stringify(ghosts);
  },
  onNotice: (text) => {
    showStageNotice(String(text || ''));
  },
};

if (typeof appCache.courseId === 'string' && RACE_COURSES[appCache.courseId]) {
  room.getState().race.courseId = appCache.courseId;
}

function focusCanvas() {
  if (el.helpDialog.open) return;
  const active = document.activeElement;
  if (
    active &&
    active !== el.canvas &&
    typeof active.blur === 'function' &&
    active.tagName !== 'BODY'
  ) {
    active.blur();
  }
  if (typeof el.canvas.focus === 'function') {
    el.canvas.focus({ preventScroll: true });
  }
}

// Cached Free4Talk iframe containers so avatars/names never reload or flicker
const racerCardMap = new Map();
const cohostRowMap = new Map();
let lastOrderSig = '';
let lastCohostSig = '';
let lastAnnouncement = '';

function announce(text) {
  if (!text || text === lastAnnouncement) return;
  lastAnnouncement = text;
  el.liveAnnouncer.textContent = text;
}

function createAvatarNode(id, size = '24px') {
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

function createNameNode(id, width = '112px', fontSize = '13px') {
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
  span.textContent = id === meId ? 'You (Host)' : `Player ${String(id).slice(0, 6)}`;
  return span;
}

function flushRoomOutbox() {
  const state = room.getState();
  const cmds = room.drainGodotCommands();
  for (let i = 0; i < cmds.length; i += 1) {
    godotCommandQueue.push(cmds[i]);
    // Close any open modal & focus canvas immediately when a race starts
    if (el.helpDialog.open) el.helpDialog.close();
    focusCanvas();
  }

  const outbound = room.drainOutbox();
  if (!free4Talk.isEmbedded || outbound.length === 0) return;

  const others = state.participants
    .map((p) => p.id)
    .filter((id) => id && id !== state.me.id);
  if (others.length === 0) return;

  for (let i = 0; i < outbound.length; i += 1) {
    const msg = outbound[i];
    if (msg.protocol === 'UDP') {
      if (msg.to === 'ALL') {
        free4Talk.sendUdpMessage(others, msg.payload);
      } else if (msg.to && msg.to !== state.me.id) {
        free4Talk.sendUdpMessage(msg.to, msg.payload);
      }
    } else if (msg.to === 'ALL') {
      free4Talk.sendTcpMessage(others, msg.payload);
    } else if (msg.to && msg.to !== state.me.id) {
      free4Talk.sendTcpMessage(msg.to, msg.payload);
    }
  }
}

function renderCountdownAndBanners(now) {
  const state = room.getState();
  const course = RACE_COURSES[state.race.courseId] || RACE_COURSES.grass_cup;

  if (state.race.active && now < state.race.countdownEndsAt) {
    const remSec = Math.ceil((state.race.countdownEndsAt - now) / 1000);
    el.countdownOverlay.hidden = false;
    el.countdownSub.textContent = course.label.toUpperCase();
    el.countdownNum.textContent = String(Math.max(1, remSec));
  } else if (
    state.race.active &&
    now >= state.race.countdownEndsAt &&
    now - state.race.countdownEndsAt < 1100
  ) {
    el.countdownOverlay.hidden = false;
    el.countdownSub.textContent = course.label.toUpperCase();
    el.countdownNum.textContent = 'GO!';
  } else {
    el.countdownOverlay.hidden = true;
  }

  if (state.race.active && state.race.winnerId) {
    const isMe = state.race.winnerId === state.me.id;
    const winTime = formatDuration(state.race.winnerTimeMs / 1000);
    el.winnerBanner.hidden = false;
    el.winnerBanner.textContent = isMe
      ? `🏆 YOU WON ${course.label} in ${winTime}!`
      : `🏆 ${course.label} won in ${winTime}!`;
    announce(el.winnerBanner.textContent);
  } else {
    el.winnerBanner.hidden = true;
  }
}

function renderStandings(ranked) {
  const state = room.getState();
  const course = RACE_COURSES[state.race.courseId] || RACE_COURSES.grass_cup;
  const orderSig = ranked.map((r) => r.id).join('|');
  const orderChanged = orderSig !== lastOrderSig;
  lastOrderSig = orderSig;

  const activeIds = new Set(ranked.map((r) => r.id));
  racerCardMap.forEach((cached, pid) => {
    if (!activeIds.has(pid)) {
      cached.li.remove();
      racerCardMap.delete(pid);
    }
  });

  for (let i = 0; i < ranked.length; i += 1) {
    const p = ranked[i];
    let cached = racerCardMap.get(p.id);
    if (!cached) {
      const li = document.createElement('li');
      li.className = 'racer-card';

      const top = document.createElement('div');
      top.className = 'racer-top';

      const identity = document.createElement('div');
      identity.className = 'racer-identity';

      const dot = document.createElement('span');
      dot.className = 'racer-dot';

      const avWrap = document.createElement('span');
      avWrap.className = 'racer-avatar';
      avWrap.appendChild(createAvatarNode(p.id, '24px'));

      const nmWrap = document.createElement('span');
      nmWrap.className = 'racer-name';
      nmWrap.appendChild(createNameNode(p.id, '112px', '13px'));

      identity.append(dot, avWrap, nmWrap);

      const score = document.createElement('span');
      score.className = 'racer-score';
      top.append(identity, score);

      const sub = document.createElement('div');
      sub.className = 'racer-sub';
      const badges = document.createElement('div');
      badges.className = 'racer-badges';
      const locWrap = document.createElement('div');
      locWrap.className = 'racer-loc-wrap';
      const stageTxt = document.createElement('span');
      const joinBtn = document.createElement('button');
      joinBtn.type = 'button';
      joinBtn.className = 'racer-join-btn';
      joinBtn.textContent = 'Join';
      joinBtn.hidden = true;
      joinBtn.addEventListener('click', () => {
        const target = joinBtn.dataset.csfn;
        if (target && room.joinPlayerStage(target)) {
          flushRoomOutbox();
          if (isCompactViewport()) {
            setPanelCollapsed(true);
          }
          renderAll();
          focusCanvas();
        }
      });
      locWrap.append(stageTxt, joinBtn);
      sub.append(badges, locWrap);

      const track = document.createElement('div');
      track.className = 'racer-bar-track';
      const fill = document.createElement('div');
      fill.className = 'racer-bar-fill';
      track.appendChild(fill);

      li.append(top, sub, track);
      cached = {
        li,
        dot,
        score,
        badges,
        stageTxt,
        joinBtn,
        fill,
        lastBadgeSig: '',
      };
      racerCardMap.set(p.id, cached);
      el.standingsList.appendChild(li);
    } else if (orderChanged) {
      el.standingsList.appendChild(cached.li);
    }

    cached.dot.style.backgroundColor = p.colorHex;
    cached.fill.style.backgroundColor = p.colorHex;
    cached.li.classList.toggle(
      'is-leader',
      i === 0 && (state.race.active || p.gemCount > 0)
    );

    const target = course.kind === 'cup' ? Math.max(1, course.stages.length) : course.targetGems;
    const progressCount = course.kind === 'cup' ? p.cupIndex : p.raceGems;
    const pct = state.race.active
      ? Math.min(100, Math.round((progressCount / target) * 100))
      : 0;
    cached.fill.style.inlineSize = `${pct}%`;

    if (p.cupFinished) {
      cached.score.textContent = `🏆 ${formatDuration(p.finishTimeMs / 1000)}`;
    } else if (state.race.active) {
      cached.score.textContent = `${progressCount}/${target} 💎`;
    } else {
      cached.score.textContent = `${p.gemCount} 💎`;
    }

    cached.stageTxt.textContent = p.loading ? `Downloading (${p.loadPct || 0}%)` : p.mapLabel;
    const canJoinPeer =
      !state.race.active &&
      !p.loading &&
      p.id !== state.me.id &&
      typeof p.csfn === 'string' &&
      p.csfn.startsWith('res://src/map/') &&
      p.csfn !== state.localGame.csfn;
    cached.joinBtn.hidden = !canJoinPeer;
    if (canJoinPeer) {
      cached.joinBtn.dataset.csfn = p.csfn;
    }

    const badgeList = [];
    if (p.isHost) badgeList.push(['Host', '']);
    else if (p.isCoHost) badgeList.push(['Co-Host', '']);
    if (p.loading) badgeList.push([`Loading ${p.loadPct || 0}%`, 'is-loading']);
    else if (p.cupFinished) badgeList.push(['Finished!', 'is-win']);
    else if (!state.race.active && p.isReady) badgeList.push(['✓ Ready', 'is-ready']);
    badgeList.push([p.shortTag, '']);

    const badgeSig = badgeList.map((b) => b[0]).join('|');
    if (badgeSig !== cached.lastBadgeSig) {
      cached.lastBadgeSig = badgeSig;
      cached.badges.replaceChildren();
      for (let b = 0; b < badgeList.length; b += 1) {
        const span = document.createElement('span');
        span.className = `mini-badge ${badgeList[b][1]}`.trim();
        span.textContent = badgeList[b][0];
        cached.badges.appendChild(span);
      }
    }
  }
}

function renderCoHosts() {
  const state = room.getState();
  const ownerSelf = room.isOwner();
  const guests = state.participants.filter((p) => p.id !== state.ownerId);

  el.cohostSection.hidden = !(ownerSelf && guests.length > 0);
  if (el.cohostSection.hidden) return;

  const sig = guests.map((g) => g.id).join('|');
  if (sig !== lastCohostSig) {
    lastCohostSig = sig;
    cohostRowMap.clear();
    el.cohostList.replaceChildren();

    for (let i = 0; i < guests.length; i += 1) {
      const g = guests[i];
      const row = document.createElement('div');
      row.className = 'cohost-row';

      const nameWrap = document.createElement('span');
      nameWrap.appendChild(createNameNode(g.id, '135px', '12px'));

      const label = document.createElement('label');
      label.className = 'cohost-label';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = g.id;
      cb.checked = state.coOwners.includes(g.id);
      cb.addEventListener('change', () => {
        const checkedIds = Array.from(
          el.cohostList.querySelectorAll('input[type="checkbox"]:checked')
        ).map((box) => box.value);
        room.setCoOwners(room.getState().me.id, checkedIds);
        flushRoomOutbox();
        renderAll();
      });

      const txt = document.createElement('span');
      txt.textContent = 'Co-Host';
      label.append(cb, txt);
      row.append(nameWrap, label);

      cohostRowMap.set(g.id, cb);
      el.cohostList.appendChild(row);
    }
  } else {
    cohostRowMap.forEach((cb, gid) => {
      cb.checked = state.coOwners.includes(gid);
    });
  }
}

function renderAll() {
  const now = Date.now();
  const state = room.getState();
  const ranked = room.getRankedPlayers();
  const meStat = ranked.find((r) => r.id === state.me.id);
  const manager = room.canManageRoom();
  const course = RACE_COURSES[state.race.courseId] || RACE_COURSES.grass_cup;

  if (meStat) {
    if (state.race.active && course.kind === 'cup') {
      el.myStatusPill.textContent = `Stage ${Math.min(
        meStat.cupIndex + 1,
        course.stages.length
      )}/${course.stages.length} · ${meStat.mapLabel}`;
    } else {
      el.myStatusPill.textContent = `${meStat.mapLabel} · 💎 ${meStat.gemCount}`;
    }
  }

  if (state.race.active) {
    el.raceHud.hidden = false;
    el.raceBadge.textContent = course.label;
    const elapsedSec = Math.max(
      0,
      Math.floor((now - state.race.startedAt) / 1000)
    );
    el.raceClock.textContent =
      now < state.race.startedAt ? 'Ready' : formatDuration(elapsedSec);
    el.raceStatePill.textContent = 'Live';
    el.raceStatePill.classList.add('is-live');
  } else {
    el.raceHud.hidden = true;
    el.raceStatePill.textContent = 'Lobby';
    el.raceStatePill.classList.remove('is-live');
  }

  el.playerCountPill.textContent = `${ranked.length} ${
    ranked.length === 1 ? 'Racer' : 'Racers'
  }`;

  // Course select & Role-aware primary action buttons
  if (el.courseSelect.value !== state.race.courseId) {
    el.courseSelect.value = state.race.courseId;
  }
  el.courseSelect.disabled = !manager || state.race.active;

  el.startRaceBtn.hidden = !manager;
  el.stopRaceBtn.hidden = !(manager && state.race.active);
  el.readyBtn.hidden = manager || state.race.active;

  if (manager) {
    el.startRaceBtn.textContent = state.race.active
      ? 'Restart Room Race'
      : ranked.length > 1
      ? 'Start Room Race'
      : 'Start Solo Cup';
    el.hostHint.textContent = state.race.active
      ? 'Grab the Gem and enter the Door to jump straight to the next stage!'
      : 'Everyone races the same sequential stages with live multiplayer ghosts.';
  } else {
    const amReady = Boolean(state.readyMap[state.me.id]);
    el.readyBtn.setAttribute('aria-pressed', amReady ? 'true' : 'false');
    el.readyBtn.textContent = amReady ? '✓ Ready!' : 'Ready Up';
    el.hostHint.textContent = state.race.active
      ? 'Race active! Grab the Gem & enter the Door to advance.'
      : 'Tap Ready Up — the Room Host will launch the race for everyone.';
  }

  renderCountdownAndBanners(now);
  renderStandings(ranked);
  renderCoHosts();
  updateHeaderToggles();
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

function setPanelCollapsed(collapsed, persistDesktop = false) {
  el.workspaceGrid.classList.toggle('is-panel-collapsed', collapsed);
  if (persistDesktop && !isCompactViewport()) {
    appCache.panelOpenDesktop = !collapsed;
    writeAppCache(appCache);
  }
  updateHeaderToggles();
}

let lastWasCompact = isCompactViewport();
if (lastWasCompact) {
  setPanelCollapsed(true, false);
} else if (appCache.panelOpenDesktop === false) {
  setPanelCollapsed(true, false);
} else {
  setPanelCollapsed(false, false);
}

window.addEventListener('resize', () => {
  const compact = isCompactViewport();
  if (compact !== lastWasCompact) {
    lastWasCompact = compact;
    setPanelCollapsed(compact ? true : appCache.panelOpenDesktop === false, false);
  } else {
    updateHeaderToggles();
  }
});

// UI Bindings
el.muteBtn.addEventListener('click', () => {
  userMuted = !userMuted;
  persistPreferences();
  syncWebAudioState();
  updateHeaderToggles();
  focusCanvas();
});

el.ghostBtn.addEventListener('click', () => {
  showGhosts = !showGhosts;
  window.__f4tRota.showGhosts = showGhosts;
  persistPreferences();
  updateHeaderToggles();
  focusCanvas();
});

el.touchBtn.addEventListener('click', () => {
  touchEnabled = !touchEnabled;
  persistPreferences();
  godotCommandQueue.push(
    JSON.stringify({ cmd: 'SET_TOUCH', enabled: touchEnabled })
  );
  updateHeaderToggles();
  focusCanvas();
});

el.panelToggleBtn.addEventListener('click', () => {
  const collapsed = !el.workspaceGrid.classList.contains('is-panel-collapsed');
  setPanelCollapsed(collapsed, true);
  focusCanvas();
});

if (el.panelCloseBtn) {
  el.panelCloseBtn.addEventListener('click', () => {
    setPanelCollapsed(true, true);
    focusCanvas();
  });
}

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

attachLightDismissFallback(el.helpDialog);
el.helpDialog.addEventListener('close', focusCanvas);

el.courseSelect.addEventListener('change', () => {
  appCache.courseId = el.courseSelect.value;
  writeAppCache(appCache);
  room.setCourseChoice(room.getState().me.id, el.courseSelect.value);
  flushRoomOutbox();
  renderAll();
  focusCanvas();
});

el.startRaceBtn.addEventListener('click', () => {
  appCache.courseId = el.courseSelect.value;
  writeAppCache(appCache);
  room.startRace(room.getState().me.id, el.courseSelect.value, Date.now());
  flushRoomOutbox();
  if (isCompactViewport()) {
    setPanelCollapsed(true, false);
  }
  renderAll();
  focusCanvas();
});

el.canvas.addEventListener('pointerdown', () => {
  focusCanvas();
  syncWebAudioState();
});

const unlockAudioOnGesture = () => {
  if (!isEffectivelyMuted()) {
    syncWebAudioState();
  }
};
window.addEventListener('pointerdown', unlockAudioOnGesture, {
  capture: true,
  passive: true,
});
window.addEventListener('keydown', unlockAudioOnGesture, {
  capture: true,
  passive: true,
});

const GAME_FORWARD_CODES = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Space',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyX',
  'KeyC',
  'KeyZ',
  'KeyR',
  'Escape',
]);

function forwardKeyToCanvas(type, event) {
  if (event.__f4tForwarded || el.helpDialog.open) return;
  if (!GAME_FORWARD_CODES.has(event.code)) return;
  const active = document.activeElement;
  if (active && active.tagName === 'SELECT') return;
  if (active === el.canvas) return;
  if (event.code === 'Space' || event.code.startsWith('Arrow')) {
    event.preventDefault();
  }
  focusCanvas();
  try {
    const cloned = new window.KeyboardEvent(type, {
      key: event.key,
      code: event.code,
      keyCode: event.keyCode,
      which: event.which,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      repeat: event.repeat,
      bubbles: true,
      cancelable: true,
    });
    cloned.__f4tForwarded = true;
    el.canvas.dispatchEvent(cloned);
  } catch (_) {}
}

window.addEventListener(
  'keydown',
  (event) => forwardKeyToCanvas('keydown', event),
  true
);
window.addEventListener(
  'keyup',
  (event) => forwardKeyToCanvas('keyup', event),
  true
);

el.readyBtn.addEventListener('click', () => {
  room.toggleReady(room.getState().me.id);
  flushRoomOutbox();
  if (isCompactViewport()) {
    setPanelCollapsed(true, false);
  }
  renderAll();
  focusCanvas();
});

el.stopRaceBtn.addEventListener('click', () => {
  room.stopRace(room.getState().me.id);
  flushRoomOutbox();
  renderAll();
  focusCanvas();
});

// Free4Talk Lifecycle Events
window.addEventListener('free4talk:me', (event) => {
  const { data } = event.detail || {};
  room.setMe(data);
  renderAll();
});

window.addEventListener('free4talk:participant-list', (event) => {
  const { data } = event.detail || {};
  room.setParticipantList(data);
  flushRoomOutbox();
  renderAll();
});

window.addEventListener('free4talk:display-mode', (event) => {
  const { data } = event.detail || {};
  const mode = typeof data === 'string' ? data : '';
  room.getState().displayMode = mode;
  systemMuted = mode === 'MINIMIZED';
  syncWebAudioState();
  updateHeaderToggles();
});

window.addEventListener('free4talk:ready', (event) => {
  const { from } = event.detail || {};
  room.onPeerReady(from);
  flushRoomOutbox();
  renderAll();
});

window.addEventListener('free4talk:message', (event) => {
  const { from, data } = event.detail || {};
  room.handleRemoteMessage(from, data, Date.now());
  if (
    isCompactViewport() &&
    data &&
    (data.cmd === 'RACE_STARTED' ||
      (data.cmd === 'ROOM_SYNC' && data.race && data.race.active))
  ) {
    setPanelCollapsed(true, false);
  }
  flushRoomOutbox();
  renderAll();
});

// Roving tabindex fallback only when native focusgroup is unsupported
if (el.toolbar && !('focusGroup' in window.HTMLElement.prototype)) {
  const tbItems = Array.from(el.toolbar.querySelectorAll('button'));
  tbItems.forEach((b, i) => {
    b.tabIndex = i === 0 ? 0 : -1;
  });
  el.toolbar.addEventListener('focusin', (ev) => {
    if (tbItems.includes(ev.target)) {
      tbItems.forEach((b) => {
        b.tabIndex = b === ev.target ? 0 : -1;
      });
    }
  });
  el.toolbar.addEventListener('keydown', (ev) => {
    const idx = tbItems.indexOf(document.activeElement);
    if (idx < 0) return;
    let nextIdx = -1;
    if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % tbItems.length;
    else if (ev.key === 'ArrowLeft')
      nextIdx = (idx - 1 + tbItems.length) % tbItems.length;
    else if (ev.key === 'Home') nextIdx = 0;
    else if (ev.key === 'End') nextIdx = tbItems.length - 1;
    if (nextIdx >= 0) {
      ev.preventDefault();
      tbItems[nextIdx].focus();
    }
  });
}

let tipHideTimer = null;
const hasNativePopover = Object.hasOwn(window.HTMLElement.prototype, 'popover');

function hideOnboardingTip(persist = true) {
  if (!el.onboardingTip) return;
  if (tipHideTimer) {
    window.clearTimeout(tipHideTimer);
    tipHideTimer = null;
  }
  if (hasNativePopover && typeof el.onboardingTip.hidePopover === 'function') {
    try {
      if (el.onboardingTip.matches(':popover-open')) {
        el.onboardingTip.hidePopover();
      }
    } catch (_) {}
  }
  el.onboardingTip.hidden = true;
  if (persist) {
    appCache.tipDismissed = true;
    writeAppCache(appCache);
  }
}

function showOnboardingTip() {
  if (!el.onboardingTip || appCache.tipDismissed) return;
  const hostTarget = room.getInitialHostTargetCsfn();
  if (hostTarget && el.onboardingTipText) {
    el.onboardingTipText.textContent =
      'Joined beside Host! Walk corners to flip gravity 90° · Collect yellow Gems!';
  }
  el.onboardingTip.hidden = false;
  if (hasNativePopover && typeof el.onboardingTip.showPopover === 'function') {
    try {
      el.onboardingTip.showPopover();
    } catch (_) {}
  }
  const scheduleTipDismiss = () => {
    tipHideTimer = window.setTimeout(() => {
      if (el.onboardingTip && el.onboardingTip.matches(':focus-within')) {
        scheduleTipDismiss();
        return;
      }
      hideOnboardingTip(true);
    }, 11000);
  };
  scheduleTipDismiss();
}

if (el.onboardingCloseBtn) {
  el.onboardingCloseBtn.addEventListener('click', () => {
    hideOnboardingTip(true);
    focusCanvas();
  });
}

// Register complete before sending READY
room.setLocalLoading(true, 0);
free4Talk.sendReady();
updateHeaderToggles();
renderAll();

window.setInterval(() => {
  renderAll();
}, 250);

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
        el.loaderStatus.textContent = `Loading ROTA... ${pct}%`;
        room.setLocalLoading(true, pct);
        flushRoomOutbox();
      } else {
        el.loaderStatus.textContent = 'Starting WebGL engine...';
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

    const maxBackingW = lowPowerMode ? 960 : 1280;
    const maxBackingH = lowPowerMode ? 540 : 720;
    const dprCap = lowPowerMode ? 1 : 1.25;
    const syncCanvasBackingSize = () => {
      const wrap = el.canvas.parentElement;
      if (!wrap) return;
      const maxW = Math.max(wrap.clientWidth, 320);
      const maxH = Math.max(wrap.clientHeight, 180);
      const targetRatio = 16 / 9;
      let fitW = maxW;
      let fitH = Math.round(fitW / targetRatio);
      if (fitH > maxH) {
        fitH = maxH;
        fitW = Math.round(fitH * targetRatio);
      }
      el.canvas.style.width = `${fitW}px`;
      el.canvas.style.height = `${fitH}px`;

      const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
      let w = Math.max(Math.floor(fitW * dpr), 320);
      let h = Math.max(Math.floor(fitH * dpr), 180);
      if (w > maxBackingW) {
        w = maxBackingW;
        h = maxBackingH;
      }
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

    room.setLocalLoading(false, 100);
    flushRoomOutbox();
    el.loaderOverlay.hidden = true;
    showOnboardingTip();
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
