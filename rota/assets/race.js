export const ROLE = {
  OWNER: 'OWNER',
  GUEST: 'GUEST',
};

export const RACE_PRESETS = {
  sprint_180: { label: '3-Min Gem Rush', kind: 'timed', durationSec: 180, targetGems: 0 },
  target_3: { label: 'First to 3 Gems', kind: 'target', durationSec: 600, targetGems: 3 },
  target_5: { label: 'First to 5 Gems', kind: 'target', durationSec: 600, targetGems: 5 },
  target_10: { label: 'First to 10 Gems', kind: 'target', durationSec: 900, targetGems: 10 },
};

export function formatMapLabel(rawMapName, csfn = '') {
  const mapName = typeof rawMapName === 'string' ? rawMapName.trim() : '';
  if (mapName) {
    if (mapName === '0/1_start') return 'Opening';
    if (mapName === '0/2_end') return 'Summit';
    if (mapName.endsWith('/0_hub')) {
      const world = mapName.split('/')[0];
      return `World ${world} Hub`;
    }
    return `W${mapName.replace('/', '-')}`;
  }
  if (typeof csfn === 'string') {
    if (csfn.includes('MenuTitle')) return 'Title';
    if (csfn.includes('Splash')) return 'Boot';
    if (csfn.includes('arcade')) return 'Arcade';
  }
  return 'Exploring';
}

export function formatDuration(seconds = 0) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function createRotaRoomController({ isEmbedded = false } = {}) {
  const state = {
    isEmbedded,
    me: { id: 'local-player', role: ROLE.OWNER },
    ownerId: 'local-player',
    coOwners: [],
    participants: [{ id: 'local-player', role: ROLE.OWNER }],
    displayMode: 'NORMAL',

    // Local telemetry from Godot Free4TalkBridge
    localGame: {
      csfn: '',
      mapName: '',
      gemCount: 0,
      clockRank: 0,
      saveTime: 0,
      saveSlot: -1,
      isArcade: false,
    },

    // Room participant game telemetry { [id]: { mapLabel, gemCount, clockRank, saveTime, raceStartGems, raceGems } }
    playerStats: {},

    // Room Race state
    race: {
      active: false,
      presetId: 'target_5',
      warpOnStart: true,
      raceId: '',
      startedAt: 0,
      endsAt: 0,
      winnerId: '',
      winnerTimeMs: 0,
    },

    outbox: [],
    godotCommands: [],
  };

  const queueMessage = (to, payload) => {
    state.outbox.push({ to, payload });
  };

  const isOwner = (actorId = state.me.id) => {
    if (!state.isEmbedded) return true;
    return Boolean(actorId && actorId === state.ownerId);
  };

  const canManageRoom = (actorId = state.me.id) => {
    if (!state.isEmbedded) return true;
    if (!actorId) return false;
    return actorId === state.ownerId || state.coOwners.includes(actorId);
  };

  const ensureStat = (id) => {
    if (!id) return null;
    if (!state.playerStats[id]) {
      state.playerStats[id] = {
        mapLabel: 'Title',
        gemCount: 0,
        clockRank: 0,
        saveTime: 0,
        raceStartGems: 0,
        raceGems: 0,
      };
    }
    return state.playerStats[id];
  };

  const recomputeRaceGems = (id) => {
    const stat = ensureStat(id);
    if (!stat) return;
    stat.raceGems = Math.max(0, (stat.gemCount || 0) - (stat.raceStartGems || 0));
  };

  const setMe = (meData) => {
    if (!meData || !meData.id) return;
    const prevId = state.me.id;
    state.me = {
      id: String(meData.id),
      role: meData.role === ROLE.OWNER ? ROLE.OWNER : ROLE.GUEST,
    };
    if (state.me.role === ROLE.OWNER) {
      state.ownerId = state.me.id;
    } else if (prevId === 'local-player') {
      state.ownerId = '';
    }
    ensureStat(state.me.id);
    if (!state.participants.some((p) => p.id === state.me.id)) {
      if (prevId === 'local-player') {
        state.participants = [{ id: state.me.id, role: state.me.role }];
      } else {
        state.participants.push({ id: state.me.id, role: state.me.role });
      }
    }
  };

  const setParticipantList = (list = []) => {
    const normalized = Array.isArray(list)
      ? list
          .filter((p) => p && p.id)
          .map((p) => ({
            id: String(p.id),
            role: p.role === ROLE.OWNER ? ROLE.OWNER : ROLE.GUEST,
          }))
      : [];

    if (normalized.length === 0) {
      if (state.me.id && state.me.id !== 'local-player') {
        state.participants = [{ id: state.me.id, role: state.me.role }];
      }
      return;
    }

    state.participants = normalized;
    const ownerEntry = normalized.find((p) => p.role === ROLE.OWNER);
    if (ownerEntry) {
      state.ownerId = ownerEntry.id;
    }
    normalized.forEach((p) => ensureStat(p.id));
  };

  const updateLocalGameState = (raw, now = Date.now()) => {
    if (!raw || typeof raw !== 'object') return false;
    const next = {
      csfn: String(raw.csfn || ''),
      mapName: String(raw.mapName || ''),
      gemCount: Math.max(0, Number(raw.gemCount) || 0),
      clockRank: Math.max(0, Number(raw.clockRank) || 0),
      saveTime: Math.max(0, Number(raw.saveTime) || 0),
      saveSlot: typeof raw.saveSlot === 'number' ? raw.saveSlot : -1,
      isArcade: Boolean(raw.isArcade),
    };
    const nextLabel = formatMapLabel(next.mapName, next.csfn);
    const stat = ensureStat(state.me.id);
    const prevGems = stat.gemCount;
    const prevLabel = stat.mapLabel;

    state.localGame = next;
    stat.mapLabel = nextLabel;
    stat.gemCount = next.gemCount;
    stat.clockRank = next.clockRank;
    stat.saveTime = next.saveTime;
    recomputeRaceGems(state.me.id);

    // Check target gem race win cleanly
    const preset = RACE_PRESETS[state.race.presetId] || RACE_PRESETS.target_5;
    if (
      state.race.active &&
      !state.race.winnerId &&
      preset.kind === 'target' &&
      stat.raceGems >= preset.targetGems
    ) {
      state.race.winnerId = state.me.id;
      state.race.winnerTimeMs = Math.max(0, now - state.race.startedAt);
      queueMessage('ALL', {
        cmd: 'RACE_WINNER',
        raceId: state.race.raceId,
        winnerId: state.me.id,
        winnerTimeMs: state.race.winnerTimeMs,
      });
    }

    const changedImportant =
      prevGems !== stat.gemCount || prevLabel !== stat.mapLabel;
    if (changedImportant) {
      queueMessage('ALL', {
        cmd: 'PLAYER_STATE',
        mapLabel: stat.mapLabel,
        gemCount: stat.gemCount,
        clockRank: stat.clockRank,
        saveTime: stat.saveTime,
      });
    }
    return changedImportant;
  };

  const setCoOwners = (actorId, coOwnerIds) => {
    if (!isOwner(actorId)) return false;
    const activeIds = new Set(state.participants.map((p) => p.id));
    state.coOwners = (Array.isArray(coOwnerIds) ? coOwnerIds : [])
      .map(String)
      .filter((id) => id !== state.ownerId && activeIds.has(id));
    queueMessage('ALL', {
      cmd: 'HOST_ROSTER',
      coOwners: state.coOwners.slice(),
    });
    return true;
  };

  const startRace = (actorId, { presetId = 'target_5', warpOnStart = true } = {}, now = Date.now()) => {
    if (!canManageRoom(actorId)) return false;
    const preset = RACE_PRESETS[presetId] ? presetId : 'target_5';
    const meta = RACE_PRESETS[preset];
    const raceId = `race-${now}`;

    state.race = {
      active: true,
      presetId: preset,
      warpOnStart: Boolean(warpOnStart),
      raceId,
      startedAt: now,
      endsAt: meta.kind === 'timed' ? now + meta.durationSec * 1000 : 0,
      winnerId: '',
      winnerTimeMs: 0,
    };

    state.participants.forEach((p) => {
      const s = ensureStat(p.id);
      s.raceStartGems = s.gemCount || 0;
      s.raceGems = 0;
    });

    state.godotCommands.push(warpOnStart ? 'START_RACE' : 'JOIN_FROM_TITLE');

    queueMessage('ALL', {
      cmd: 'RACE_STARTED',
      raceId,
      presetId: preset,
      warpOnStart: Boolean(warpOnStart),
      startedAt: state.race.startedAt,
      endsAt: state.race.endsAt,
    });
    return true;
  };

  const stopRace = (actorId) => {
    if (!canManageRoom(actorId)) return false;
    state.race.active = false;
    queueMessage('ALL', { cmd: 'RACE_STOPPED', raceId: state.race.raceId });
    return true;
  };

  const onPeerReady = (peerId) => {
    if (!peerId || peerId === state.me.id) return;
    const myStat = ensureStat(state.me.id);
    queueMessage(peerId, {
      cmd: 'PLAYER_STATE',
      mapLabel: myStat.mapLabel,
      gemCount: myStat.gemCount,
      clockRank: myStat.clockRank,
      saveTime: myStat.saveTime,
    });
    if (isOwner(state.me.id)) {
      queueMessage(peerId, {
        cmd: 'ROOM_SYNC',
        coOwners: state.coOwners.slice(),
        race: { ...state.race },
      });
    }
  };

  const handleRemoteMessage = (fromId, rawData, now = Date.now()) => {
    if (!fromId || fromId === state.me.id) return;
    let msg = rawData;
    if (typeof rawData === 'string') {
      try {
        msg = JSON.parse(rawData);
      } catch (_) {
        return;
      }
    }
    if (!msg || typeof msg !== 'object' || typeof msg.cmd !== 'string') return;

    switch (msg.cmd) {
      case 'HOST_ROSTER': {
        if (!isOwner(fromId)) return;
        state.coOwners = Array.isArray(msg.coOwners) ? msg.coOwners.map(String) : [];
        break;
      }
      case 'PLAYER_STATE': {
        const stat = ensureStat(fromId);
        stat.mapLabel = String(msg.mapLabel || 'Exploring');
        stat.gemCount = Math.max(0, Number(msg.gemCount) || 0);
        stat.clockRank = Math.max(0, Number(msg.clockRank) || 0);
        stat.saveTime = Math.max(0, Number(msg.saveTime) || 0);
        recomputeRaceGems(fromId);

        const preset = RACE_PRESETS[state.race.presetId] || RACE_PRESETS.target_5;
        if (
          state.race.active &&
          !state.race.winnerId &&
          preset.kind === 'target' &&
          stat.raceGems >= preset.targetGems
        ) {
          state.race.winnerId = fromId;
          state.race.winnerTimeMs = Math.max(0, now - state.race.startedAt);
        }
        break;
      }
      case 'ROOM_SYNC': {
        if (!isOwner(fromId)) return;
        if (Array.isArray(msg.coOwners)) state.coOwners = msg.coOwners.map(String);
        if (msg.race && typeof msg.race === 'object') {
          state.race = { ...state.race, ...msg.race };
          if (state.race.active) {
            state.participants.forEach((p) => {
              const s = ensureStat(p.id);
              s.raceStartGems = s.gemCount || 0;
              s.raceGems = 0;
            });
          }
        }
        break;
      }
      case 'RACE_STARTED': {
        if (!canManageRoom(fromId)) return;
        state.race = {
          active: true,
          presetId: RACE_PRESETS[msg.presetId] ? msg.presetId : 'target_5',
          warpOnStart: Boolean(msg.warpOnStart),
          raceId: String(msg.raceId || ''),
          startedAt: Number(msg.startedAt) || now,
          endsAt: Number(msg.endsAt) || 0,
          winnerId: '',
          winnerTimeMs: 0,
        };
        state.participants.forEach((p) => {
          const s = ensureStat(p.id);
          s.raceStartGems = s.gemCount || 0;
          s.raceGems = 0;
        });
        state.godotCommands.push(msg.warpOnStart ? 'START_RACE' : 'JOIN_FROM_TITLE');
        break;
      }
      case 'RACE_STOPPED': {
        if (!canManageRoom(fromId)) return;
        state.race.active = false;
        break;
      }
      case 'RACE_WINNER': {
        if (!state.race.active || state.race.winnerId) return;
        if (msg.raceId !== state.race.raceId) return;
        state.race.winnerId = fromId;
        state.race.winnerTimeMs = Math.max(0, Number(msg.winnerTimeMs) || 0);
        break;
      }
      default:
        break;
    }
  };

  const getRankedPlayers = () =>
    state.participants
      .map((p) => ({
        ...p,
        ...(ensureStat(p.id) || {}),
        isHost: p.role === ROLE.OWNER,
        isCoHost: state.coOwners.includes(p.id),
      }))
      .sort((a, b) => {
        if (state.race.active) {
          if (b.raceGems !== a.raceGems) return b.raceGems - a.raceGems;
        }
        if (b.gemCount !== a.gemCount) return b.gemCount - a.gemCount;
        return a.saveTime - b.saveTime;
      });

  const tick = (now = Date.now()) => {
    if (
      state.race.active &&
      !state.race.winnerId &&
      state.race.endsAt > 0 &&
      now >= state.race.endsAt
    ) {
      const top = getRankedPlayers()[0];
      state.race.winnerId = top ? top.id : state.me.id;
      state.race.winnerTimeMs = Math.max(0, now - state.race.startedAt);
    }
  };

  const drainOutbox = () => state.outbox.splice(0, state.outbox.length);
  const drainGodotCommands = () =>
    state.godotCommands.splice(0, state.godotCommands.length);

  return {
    getState: () => state,
    isOwner,
    canManageRoom,
    setMe,
    setParticipantList,
    updateLocalGameState,
    setCoOwners,
    startRace,
    stopRace,
    onPeerReady,
    handleRemoteMessage,
    getRankedPlayers,
    tick,
    drainOutbox,
    drainGodotCommands,
  };
}
