export const ROLE = {
  OWNER: 'OWNER',
  GUEST: 'GUEST',
};

export const RACER_COLORS = [
  '#38bdf8', // Sky
  '#facc15', // Gold
  '#fb7185', // Coral
  '#34d399', // Mint
  '#c084fc', // Violet
  '#a3e635', // Lime
];

export const RACE_COURSES = {
  grass_cup: {
    id: 'grass_cup',
    label: 'Grassland Cup (5 Stages)',
    kind: 'cup',
    targetGems: 5,
    durationSec: 600,
    stages: [
      'res://src/map/worlds/1/2.tscn',
      'res://src/map/worlds/1/3.tscn',
      'res://src/map/worlds/1/4.tscn',
      'res://src/map/worlds/1/5.tscn',
      'res://src/map/worlds/1/7.tscn',
    ],
  },
  stone_cup: {
    id: 'stone_cup',
    label: 'Stone Spire Cup (5 Stages)',
    kind: 'cup',
    targetGems: 5,
    durationSec: 600,
    stages: [
      'res://src/map/worlds/2/1.tscn',
      'res://src/map/worlds/2/2.tscn',
      'res://src/map/worlds/2/3.tscn',
      'res://src/map/worlds/2/4.tscn',
      'res://src/map/worlds/2/5.tscn',
    ],
  },
  cacti_cup: {
    id: 'cacti_cup',
    label: 'Sunset Sands Cup (5 Stages)',
    kind: 'cup',
    targetGems: 5,
    durationSec: 600,
    stages: [
      'res://src/map/worlds/3/1.tscn',
      'res://src/map/worlds/3/2.tscn',
      'res://src/map/worlds/3/3.tscn',
      'res://src/map/worlds/3/4.tscn',
      'res://src/map/worlds/3/5.tscn',
    ],
  },
  snow_cup: {
    id: 'snow_cup',
    label: 'Crystal Snow Cup (5 Stages)',
    kind: 'cup',
    targetGems: 5,
    durationSec: 600,
    stages: [
      'res://src/map/worlds/2A/1.tscn',
      'res://src/map/worlds/2A/2.tscn',
      'res://src/map/worlds/2A/4.tscn',
      'res://src/map/worlds/2A/5.tscn',
      'res://src/map/worlds/2A/6.tscn',
    ],
  },
  gem_hunt: {
    id: 'gem_hunt',
    label: 'Open Hunt (First to 5 Gems)',
    kind: 'hunt',
    targetGems: 5,
    durationSec: 300,
    stages: [],
  },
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
    if (csfn.includes('MenuTitle')) return 'Lobby';
    if (csfn.includes('Splash')) return 'Boot';
    if (csfn.includes('arcade')) return 'Arcade';
  }
  return 'Lobby';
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

    // Lobby ready flags { [id]: boolean }
    readyMap: {},

    // Local telemetry pushed by Free4TalkBridge.gd
    localGame: {
      csfn: '',
      mapName: '',
      gemCount: 0,
      clockRank: 0,
      saveTime: 0,
      saveSlot: -1,
      cupActive: false,
      cupIndex: 0,
      cupTotal: 0,
      cupGems: 0,
      cupFinished: false,
      raceId: '',
      loading: true,
      loadPct: 0,
    },

    // All connected participants telemetry { [id]: { ... } }
    playerStats: {},

    // Live Ghost poses { [id]: { id, m, x, y, d, fx, w, j, c, lbl, seenAt } }
    remotePoses: {},

    // Room Race Session state
    race: {
      active: false,
      courseId: 'grass_cup',
      raceId: '',
      startedAt: 0,
      countdownEndsAt: 0,
      winnerId: '',
      winnerTimeMs: 0,
    },

    outbox: [], // { protocol: 'TCP'|'UDP', to: 'ALL'|string, payload: object }
    godotCommands: [], // JSON command strings consumed by Free4TalkBridge.gd
  };

  let lastTcpPoseAt = 0;
  let lastPoseMap = '';

  const queueTcp = (to, payload) => {
    state.outbox.push({ protocol: 'TCP', to, payload });
  };

  const queueUdp = (to, payload) => {
    state.outbox.push({ protocol: 'UDP', to, payload });
  };

  const getActiveIds = () => state.participants.map((p) => p.id);

  const isOwner = (actorId = state.me.id) => {
    if (!state.isEmbedded) return true;
    const aid = actorId != null ? String(actorId) : '';
    if (!aid) return false;
    return aid === state.ownerId;
  };

  const canManageRoom = (actorId = state.me.id) => {
    if (!state.isEmbedded) return true;
    const aid = actorId != null ? String(actorId) : '';
    if (!aid) return false;
    if (aid === state.ownerId || state.coOwners.includes(aid)) return true;

    // Fallback resilience if Host left room without leaving an active Co-Host
    const activeIds = getActiveIds();
    const ownerOnline = state.ownerId && activeIds.includes(state.ownerId);
    if (!ownerOnline) {
      const onlineCoHost = state.coOwners.find((id) => activeIds.includes(id));
      if (onlineCoHost) return aid === onlineCoHost;
      if (activeIds.length > 0) return aid === activeIds[0];
    }
    return false;
  };

  const getRosterOrdered = () => {
    return state.participants.slice().sort((a, b) => {
      const aOwner = a.id === state.ownerId || a.role === ROLE.OWNER;
      const bOwner = b.id === state.ownerId || b.role === ROLE.OWNER;
      if (aOwner !== bOwner) return aOwner ? -1 : 1;
      return a.id.localeCompare(b.id);
    });
  };

  const getColorSlot = (id) => {
    const ordered = getRosterOrdered();
    const idx = ordered.findIndex((p) => p.id === String(id));
    return idx >= 0 ? idx % RACER_COLORS.length : 0;
  };

  const getPlayerShortTag = (id) => {
    const ordered = getRosterOrdered();
    const idx = ordered.findIndex((p) => p.id === String(id));
    return idx >= 0 ? `P${idx + 1}` : 'P';
  };

  const ensureStat = (id) => {
    const sid = id != null ? String(id) : '';
    if (!sid) return null;
    if (!state.playerStats[sid]) {
      state.playerStats[sid] = {
        csfn: '',
        mapName: '',
        mapLabel: 'Lobby',
        gemCount: 0,
        raceGems: 0,
        cupIndex: 0,
        cupTotal: 0,
        cupFinished: false,
        finishTimeMs: 0,
        saveTime: 0,
        loading: false,
        loadPct: 100,
      };
    }
    return state.playerStats[sid];
  };

  const setMe = (meData) => {
    if (!meData || meData.id == null) return;
    const prevId = state.me.id;
    const nextId = String(meData.id);
    const nextRole = meData.role === ROLE.OWNER ? ROLE.OWNER : ROLE.GUEST;
    state.me = { id: nextId, role: nextRole };

    if (nextRole === ROLE.OWNER) {
      state.ownerId = nextId;
    } else if (prevId === 'local-player') {
      state.ownerId = '';
    }

    ensureStat(nextId);
    if (!state.participants.some((p) => p.id === nextId)) {
      if (prevId === 'local-player') {
        state.participants = [{ id: nextId, role: nextRole }];
      } else {
        state.participants.push({ id: nextId, role: nextRole });
      }
    }
  };

  const setParticipantList = (list = []) => {
    const normalized = Array.isArray(list)
      ? list
          .filter((p) => p != null && (typeof p === 'string' || p.id != null))
          .map((p) =>
            typeof p === 'string'
              ? { id: String(p), role: ROLE.GUEST }
              : {
                  id: String(p.id),
                  role: p.role === ROLE.OWNER ? ROLE.OWNER : ROLE.GUEST,
                }
          )
      : [];

    const prevIds = new Set(state.participants.map((p) => p.id));

    if (
      state.me.id &&
      state.me.id !== 'local-player' &&
      !normalized.some((p) => p.id === state.me.id)
    ) {
      normalized.push({ id: state.me.id, role: state.me.role });
    }

    if (normalized.length === 0) {
      if (state.me.id && state.me.id !== 'local-player') {
        state.participants = [{ id: state.me.id, role: state.me.role }];
      }
      return;
    }

    // Deduplicate by id while preserving OWNER role if seen anywhere
    const dedupMap = new Map();
    normalized.forEach((p) => {
      const existing = dedupMap.get(p.id);
      if (!existing || p.role === ROLE.OWNER) {
        dedupMap.set(p.id, p);
      }
    });
    const merged = Array.from(dedupMap.values());

    state.participants = merged;
    const ownerEntry = merged.find((p) => p.role === ROLE.OWNER);
    if (ownerEntry) {
      state.ownerId = ownerEntry.id;
    } else if (state.me.role === ROLE.OWNER && state.me.id !== 'local-player') {
      state.ownerId = state.me.id;
    }

    let hasNewJoiner = false;
    merged.forEach((p) => {
      ensureStat(p.id);
      if (!prevIds.has(p.id) && p.id !== state.me.id) {
        hasNewJoiner = true;
      }
    });

    // Proactively sync state & pose whenever a new participant connects
    if (hasNewJoiner) {
      lastTcpPoseAt = 0;
      const myStat = ensureStat(state.me.id);
      queueTcp('ALL', {
        cmd: 'PLAYER_STATE',
        raceId: state.race.raceId,
        csfn: myStat.csfn || state.localGame.csfn || '',
        mapName: myStat.mapName,
        mapLabel: myStat.mapLabel,
        gemCount: myStat.gemCount,
        raceGems: myStat.raceGems,
        cupIndex: myStat.cupIndex,
        cupTotal: myStat.cupTotal,
        cupFinished: myStat.cupFinished,
        finishTimeMs: myStat.finishTimeMs,
        loading: Boolean(myStat.loading),
        loadPct: Number(myStat.loadPct) || 0,
      });
      if (canManageRoom(state.me.id)) {
        queueTcp('ALL', {
          cmd: 'ROOM_SYNC',
          ownerId: state.ownerId,
          coOwners: state.coOwners.slice(),
          readyMap: { ...state.readyMap },
          race: { ...state.race },
        });
      }
    }

    // Prune vanished peers' ghosts
    const activeSet = new Set(merged.map((p) => p.id));
    Object.keys(state.remotePoses).forEach((pid) => {
      if (!activeSet.has(pid)) {
        delete state.remotePoses[pid];
      }
    });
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
      cupActive: Boolean(raw.cupActive),
      cupIndex: Math.max(0, Number(raw.cupIndex) || 0),
      cupTotal: Math.max(0, Number(raw.cupTotal) || 0),
      cupGems: Math.max(0, Number(raw.cupGems) || 0),
      cupFinished: Boolean(raw.cupFinished),
      raceId: String(raw.raceId || ''),
    };

    const nextLabel = formatMapLabel(next.mapName, next.csfn);
    const stat = ensureStat(state.me.id);
    const prevSig = `${stat.csfn}|${stat.mapLabel}|${stat.gemCount}|${stat.raceGems}|${stat.cupIndex}|${stat.cupFinished}|${stat.loading}`;

    state.localGame = { ...next, loading: false, loadPct: 100 };
    stat.csfn = next.csfn;
    stat.mapName = next.mapName;
    stat.mapLabel = nextLabel;
    stat.gemCount = next.gemCount;
    stat.saveTime = next.saveTime;
    stat.loading = false;
    stat.loadPct = 100;

    const matchRace = !next.raceId || !state.race.raceId || next.raceId === state.race.raceId;
    if (state.race.active && matchRace) {
      stat.raceGems = next.cupGems;
      stat.cupIndex = next.cupIndex;
      stat.cupTotal = next.cupTotal;

      const course = RACE_COURSES[state.race.courseId] || RACE_COURSES.grass_cup;
      const hitGoal =
        (course.kind === 'cup' && next.cupFinished) ||
        (course.kind === 'hunt' && next.cupGems >= course.targetGems);

      if (hitGoal && !stat.cupFinished) {
        stat.cupFinished = true;
        stat.finishTimeMs = Math.max(100, now - state.race.startedAt);
        if (!state.race.winnerId) {
          state.race.winnerId = state.me.id;
          state.race.winnerTimeMs = stat.finishTimeMs;
          queueTcp('ALL', {
            cmd: 'RACE_FINISH',
            raceId: state.race.raceId,
            winnerId: state.me.id,
            finishTimeMs: stat.finishTimeMs,
          });
        }
      }
    }

    const nextSig = `${stat.csfn}|${stat.mapLabel}|${stat.gemCount}|${stat.raceGems}|${stat.cupIndex}|${stat.cupFinished}|${stat.loading}`;
    if (nextSig !== prevSig) {
      queueTcp('ALL', {
        cmd: 'PLAYER_STATE',
        raceId: state.race.raceId,
        csfn: stat.csfn,
        mapName: stat.mapName,
        mapLabel: stat.mapLabel,
        gemCount: stat.gemCount,
        raceGems: stat.raceGems,
        cupIndex: stat.cupIndex,
        cupTotal: stat.cupTotal,
        cupFinished: stat.cupFinished,
        finishTimeMs: stat.finishTimeMs,
        loading: false,
        loadPct: 100,
      });
      return true;
    }
    return false;
  };

  let lastBroadcastLoadBucket = -1;

  const setLocalLoading = (isLoading, rawPct = 0) => {
    const loading = Boolean(isLoading);
    const loadPct = loading
      ? Math.max(0, Math.min(99, Math.round(Number(rawPct) || 0)))
      : 100;
    state.localGame.loading = loading;
    state.localGame.loadPct = loadPct;
    const stat = ensureStat(state.me.id);
    stat.loading = loading;
    stat.loadPct = loadPct;
    if (loading) {
      stat.mapLabel = `Loading ${loadPct}%`;
    }
    const bucket = loading ? Math.floor(loadPct / 25) : 4;
    if (bucket !== lastBroadcastLoadBucket) {
      lastBroadcastLoadBucket = bucket;
      queueTcp('ALL', {
        cmd: 'PLAYER_STATE',
        raceId: state.race.raceId,
        csfn: stat.csfn || '',
        mapName: stat.mapName || '',
        mapLabel: stat.mapLabel,
        gemCount: stat.gemCount,
        raceGems: stat.raceGems,
        cupIndex: stat.cupIndex,
        cupTotal: stat.cupTotal,
        cupFinished: stat.cupFinished,
        finishTimeMs: stat.finishTimeMs,
        loading,
        loadPct,
      });
    }
  };

  const getInitialHostTargetCsfn = () => {
    if (state.race.active) return '';
    const candidateIds = [state.ownerId, ...state.coOwners];
    for (let i = 0; i < candidateIds.length; i += 1) {
      const pid = candidateIds[i];
      if (!pid || pid === state.me.id) continue;
      const peerStat = state.playerStats[pid];
      if (
        peerStat &&
        typeof peerStat.csfn === 'string' &&
        peerStat.csfn.startsWith('res://src/map/') &&
        !peerStat.csfn.includes('Splash') &&
        !peerStat.csfn.includes('MenuTitle')
      ) {
        return peerStat.csfn;
      }
    }
    return '';
  };

  const updateLocalPose = (pose, now = Date.now()) => {
    if (!pose || typeof pose !== 'object' || !pose.m) return;
    if (state.participants.length < 2) return;
    const mapStr = String(pose.m);
    const payload = {
      cmd: 'POS',
      m: mapStr,
      x: Math.round(Number(pose.x) || 0),
      y: Math.round(Number(pose.y) || 0),
      d: Number(pose.d) || 0,
      fx: Number(pose.fx) || 1,
      w: Number(pose.w) || 0,
      j: Number(pose.j) || 0,
      st: Array.isArray(pose.st) ? pose.st.slice(0, 7).map(Number) : [],
      t: now,
    };
    const needTcp =
      mapStr !== lastPoseMap ||
      Boolean(pose.hb) ||
      now - lastTcpPoseAt >= 1800;
    if (needTcp) {
      lastPoseMap = mapStr;
      lastTcpPoseAt = now;
      queueTcp('ALL', payload);
    } else {
      queueUdp('ALL', payload);
    }
  };

  const setCourseChoice = (actorId, courseId) => {
    if (!canManageRoom(actorId) || !RACE_COURSES[courseId]) return false;
    state.race.courseId = courseId;
    queueTcp('ALL', {
      cmd: 'COURSE_SELECTED',
      courseId,
    });
    return true;
  };

  const toggleReady = (actorId = state.me.id) => {
    const sid = String(actorId);
    if (!sid) return false;
    state.readyMap[sid] = !state.readyMap[sid];
    queueTcp('ALL', {
      cmd: 'READY_STATUS',
      ready: Boolean(state.readyMap[sid]),
    });
    return true;
  };

  const setCoOwners = (actorId, coOwnerIds) => {
    if (!isOwner(actorId)) return false;
    const activeIds = new Set(getActiveIds());
    state.coOwners = (Array.isArray(coOwnerIds) ? coOwnerIds : [])
      .map(String)
      .filter((id) => id !== state.ownerId && activeIds.has(id));
    queueTcp('ALL', {
      cmd: 'HOST_ROSTER',
      coOwners: state.coOwners.slice(),
    });
    return true;
  };

  const startRace = (actorId = state.me.id, courseIdInput, now = Date.now()) => {
    if (!canManageRoom(actorId)) return false;
    const courseId = RACE_COURSES[courseIdInput]
      ? courseIdInput
      : state.race.courseId || 'grass_cup';
    const course = RACE_COURSES[courseId];
    const raceId = `race-${now}`;
    const countdownMs = 2000;

    state.race = {
      active: true,
      courseId,
      raceId,
      startedAt: now + countdownMs,
      countdownEndsAt: now + countdownMs,
      winnerId: '',
      winnerTimeMs: 0,
    };

    state.participants.forEach((p) => {
      const s = ensureStat(p.id);
      s.raceGems = 0;
      s.cupIndex = 0;
      s.cupTotal = course.stages.length;
      s.cupFinished = false;
      s.finishTimeMs = 0;
      state.readyMap[p.id] = false;
    });

    state.godotCommands.push(
      JSON.stringify({
        cmd: 'START_COURSE',
        raceId,
        courseId,
        stages: course.stages,
      })
    );

    queueTcp('ALL', {
      cmd: 'RACE_STARTED',
      raceId,
      courseId,
      startedAt: state.race.startedAt,
      countdownEndsAt: state.race.countdownEndsAt,
    });
    return true;
  };

  const stopRace = (actorId = state.me.id) => {
    if (!canManageRoom(actorId)) return false;
    state.race.active = false;
    state.godotCommands.push(JSON.stringify({ cmd: 'STOP_RACE' }));
    queueTcp('ALL', {
      cmd: 'RACE_STOPPED',
      raceId: state.race.raceId,
    });
    return true;
  };

  const joinPlayerStage = (targetCsfn) => {
    if (!targetCsfn || typeof targetCsfn !== 'string' || state.race.active) {
      return false;
    }
    state.godotCommands.push(
      JSON.stringify({ cmd: 'WARP_TO', csfn: targetCsfn })
    );
    return true;
  };

  const onPeerReady = (rawPeerId) => {
    const peerId = rawPeerId != null ? String(rawPeerId) : '';
    if (!peerId || peerId === state.me.id) return;

    const myStat = ensureStat(state.me.id);
    queueTcp(peerId, {
      cmd: 'PLAYER_STATE',
      raceId: state.race.raceId,
      csfn: myStat.csfn || state.localGame.csfn || '',
      mapName: myStat.mapName,
      mapLabel: myStat.mapLabel,
      gemCount: myStat.gemCount,
      raceGems: myStat.raceGems,
      cupIndex: myStat.cupIndex,
      cupTotal: myStat.cupTotal,
      cupFinished: myStat.cupFinished,
      finishTimeMs: myStat.finishTimeMs,
      loading: Boolean(myStat.loading),
      loadPct: Number(myStat.loadPct) || 0,
    });
    if (canManageRoom(state.me.id)) {
      queueTcp(peerId, {
        cmd: 'ROOM_SYNC',
        ownerId: state.ownerId,
        coOwners: state.coOwners.slice(),
        readyMap: { ...state.readyMap },
        race: { ...state.race },
      });
    }
  };

  const handleRemoteMessage = (rawFromId, rawData, now = Date.now()) => {
    const fromId = rawFromId != null ? String(rawFromId) : '';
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
      case 'POS': {
        if (typeof msg.m !== 'string') return;
        state.remotePoses[fromId] = {
          id: fromId,
          m: msg.m,
          x: Number(msg.x) || 0,
          y: Number(msg.y) || 0,
          d: Number(msg.d) || 0,
          fx: Number(msg.fx) || 1,
          w: Number(msg.w) || 0,
          j: Number(msg.j) || 0,
          st: Array.isArray(msg.st) ? msg.st.slice(0, 7).map(Number) : [],
          c: getColorSlot(fromId),
          lbl: getPlayerShortTag(fromId),
          seenAt: now,
        };
        break;
      }
      case 'HOST_ROSTER': {
        if (!isOwner(fromId)) return;
        state.coOwners = Array.isArray(msg.coOwners) ? msg.coOwners.map(String) : [];
        break;
      }
      case 'COURSE_SELECTED': {
        if (!canManageRoom(fromId)) return;
        if (RACE_COURSES[msg.courseId]) {
          state.race.courseId = msg.courseId;
        }
        break;
      }
      case 'READY_STATUS': {
        state.readyMap[fromId] = Boolean(msg.ready);
        break;
      }
      case 'ROOM_SYNC': {
        if (!canManageRoom(fromId) && fromId !== state.ownerId) return;
        if (msg.ownerId && !state.ownerId) state.ownerId = String(msg.ownerId);
        if (Array.isArray(msg.coOwners)) state.coOwners = msg.coOwners.map(String);
        if (msg.readyMap && typeof msg.readyMap === 'object') {
          state.readyMap = { ...state.readyMap, ...msg.readyMap };
        }
        if (msg.race && typeof msg.race === 'object') {
          const prevActive = state.race.active;
          const prevId = state.race.raceId;
          state.race = { ...state.race, ...msg.race };
          if (state.race.active && (!prevActive || state.race.raceId !== prevId)) {
            const course = RACE_COURSES[state.race.courseId] || RACE_COURSES.grass_cup;
            state.godotCommands.push(
              JSON.stringify({
                cmd: 'START_COURSE',
                raceId: state.race.raceId,
                courseId: state.race.courseId,
                stages: course.stages,
              })
            );
          }
        }
        break;
      }
      case 'PLAYER_STATE': {
        const stat = ensureStat(fromId);
        if (typeof msg.csfn === 'string' && msg.csfn) {
          stat.csfn = msg.csfn;
        }
        stat.mapName = String(msg.mapName || '');
        stat.mapLabel = String(msg.mapLabel || 'Exploring');
        stat.gemCount = Math.max(0, Number(msg.gemCount) || 0);
        stat.loading = Boolean(msg.loading);
        stat.loadPct = typeof msg.loadPct === 'number' ? msg.loadPct : 100;
        if (!msg.raceId || msg.raceId === state.race.raceId) {
          stat.raceGems = Math.max(0, Number(msg.raceGems) || 0);
          stat.cupIndex = Math.max(0, Number(msg.cupIndex) || 0);
          stat.cupTotal = Math.max(0, Number(msg.cupTotal) || 0);
          stat.cupFinished = Boolean(msg.cupFinished);
          stat.finishTimeMs = Math.max(0, Number(msg.finishTimeMs) || 0);
        }
        break;
      }
      case 'RACE_STARTED': {
        if (!canManageRoom(fromId)) return;
        const courseId = RACE_COURSES[msg.courseId] ? msg.courseId : 'grass_cup';
        const course = RACE_COURSES[courseId];
        state.race = {
          active: true,
          courseId,
          raceId: String(msg.raceId || ''),
          startedAt: Number(msg.startedAt) || now + 3000,
          countdownEndsAt: Number(msg.countdownEndsAt) || now + 3000,
          winnerId: '',
          winnerTimeMs: 0,
        };
        state.participants.forEach((p) => {
          const s = ensureStat(p.id);
          s.raceGems = 0;
          s.cupIndex = 0;
          s.cupTotal = course.stages.length;
          s.cupFinished = false;
          s.finishTimeMs = 0;
          state.readyMap[p.id] = false;
        });
        state.godotCommands.push(
          JSON.stringify({
            cmd: 'START_COURSE',
            raceId: state.race.raceId,
            courseId,
            stages: course.stages,
          })
        );
        break;
      }
      case 'RACE_STOPPED': {
        if (!canManageRoom(fromId)) return;
        state.race.active = false;
        state.godotCommands.push(JSON.stringify({ cmd: 'STOP_RACE' }));
        break;
      }
      case 'RACE_FINISH': {
        if (!state.race.active || state.race.winnerId) return;
        if (msg.raceId !== state.race.raceId) return;
        state.race.winnerId = fromId;
        state.race.winnerTimeMs = Math.max(100, Number(msg.finishTimeMs) || 0);
        const s = ensureStat(fromId);
        s.cupFinished = true;
        s.finishTimeMs = state.race.winnerTimeMs;
        break;
      }
      default:
        break;
    }
  };

  const getRankedPlayers = () => {
    const course = RACE_COURSES[state.race.courseId] || RACE_COURSES.grass_cup;
    return state.participants
      .map((p) => ({
        ...p,
        ...(ensureStat(p.id) || {}),
        colorHex: RACER_COLORS[getColorSlot(p.id)],
        shortTag: getPlayerShortTag(p.id),
        isHost: p.role === ROLE.OWNER,
        isCoHost: state.coOwners.includes(p.id),
        isReady: Boolean(state.readyMap[p.id]),
      }))
      .sort((a, b) => {
        if (state.race.active) {
          if (a.cupFinished !== b.cupFinished) return a.cupFinished ? -1 : 1;
          if (a.cupFinished && b.cupFinished) {
            return a.finishTimeMs - b.finishTimeMs;
          }
          if (b.raceGems !== a.raceGems) return b.raceGems - a.raceGems;
          if (course.kind === 'cup' && b.cupIndex !== a.cupIndex) {
            return b.cupIndex - a.cupIndex;
          }
        }
        if (b.gemCount !== a.gemCount) return b.gemCount - a.gemCount;
        return a.saveTime - b.saveTime;
      });
  };

  const getRemoteGhosts = (now = Date.now()) => {
    const out = [];
    Object.keys(state.remotePoses).forEach((pid) => {
      const p = state.remotePoses[pid];
      if (now - p.seenAt > 20000) {
        delete state.remotePoses[pid];
      } else {
        out.push(p);
      }
    });
    return out;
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
    setLocalLoading,
    getInitialHostTargetCsfn,
    updateLocalPose,
    setCourseChoice,
    toggleReady,
    setCoOwners,
    startRace,
    stopRace,
    onPeerReady,
    handleRemoteMessage,
    getRankedPlayers,
    getRemoteGhosts,
    joinPlayerStage,
    drainOutbox,
    drainGodotCommands,
  };
}
