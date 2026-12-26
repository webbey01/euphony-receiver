'use strict';
const NS = 'urn:x-cast:com.euphony.receiver';
const context = cast.framework.CastReceiverContext.getInstance();
const player = context.getPlayerManager();
let extras = {}, duration = 0, clock = null, lyricClock = null, mediaTrackId = null;
let lyricsData = null, lastLyricIndex = null, lyricsSignature = '', lyricsOn = false;
const pendingLyrics = new Map();
const el = id => document.getElementById(id);
const text = (id, value) => { const node = el(id); if (node) node.textContent = value ?? ''; };

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function fmt(value) {
  value = Math.floor(finite(value));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

function setLiked(value) {
  el('like').textContent = value ? '♥' : '♡';
  el('like').setAttribute('aria-pressed', String(!!value));
}

function send(action) { context.sendCustomMessage(NS, undefined, { action }); }

function applyExtras(data) {
  extras = { ...extras, ...data };
  const palette = data.theme === 'inferno' ? ['#ff6a18', '#2a0c08'] : data.theme === 'rose' ? ['#ff78b7', '#210d1c'] : ['#00d9ff', '#07111b'];
  document.documentElement.style.setProperty('--accent', palette[0]);
  document.documentElement.style.setProperty('--glow', palette[0] + '55');
  document.documentElement.style.setProperty('--bg', palette[1]);
  setLiked(data.liked);
  const queue = Array.isArray(data.queue) ? data.queue : [];
  el('queue').replaceChildren(...queue.slice(0, 3).map(item => {
    const div = document.createElement('div'), title = document.createElement('span'), artist = document.createElement('small');
    title.textContent = item.title || '';
    artist.textContent = item.artist || '';
    div.append(title, artist);
    div.tabIndex = 0;
    div.setAttribute('role', 'button');
    div.addEventListener('click', () => send('skip'));
    return div;
  }));
  if (!el('screen').classList.contains('idle')) fit();
}

context.addCustomMessageListener(NS, event => {
  const data = event.data || {};
  if (data.type === 'now-playing-extras') applyExtras(data);
  if (data.type === 'liked') setLiked(data.liked);
  if (data.type === 'lyrics') receiveLyrics(data);
});

function fit() {
  // A long title gets smaller until the screen holds everything.
  const title = el('title'), column = title.parentElement;
  title.style.fontSize = '';
  let size = parseFloat(getComputedStyle(title).fontSize);
  while (size > 22 && column.offsetHeight > innerHeight * .94) {
    size -= 2;
    title.style.fontSize = `${size}px`;
  }
}

function lyricStatus(status) {
  return ({ loading: 'Looking for the words…', none: 'No words found for this song.', instrumental: 'This one has no words.', unreachable: "The lyrics site doesn't answer.", off: 'No words for this song yet.' })[status] || 'No words found for this song.';
}

function clearLyrics(leaveLayout = false) {
  lyricsData = null;
  lastLyricIndex = null;
  lyricsSignature = '';
  if (!leaveLayout) el('screen').classList.remove('words');
  text('lyricsStatus', '');
  el('lyricsWindow').replaceChildren();
}

function receiveLyrics(data) {
  if (!data.on) {
    lyricsOn = false;
    pendingLyrics.clear();
    clearLyrics();
    return;
  }
  lyricsOn = true;
  const saved = data.trackId ? pendingLyrics.get(data.trackId) : null;
  if (data.status === 'loading' && saved?.status === 'ready') return;
  if (data.trackId) pendingLyrics.set(data.trackId, data);
  if (pendingLyrics.size > 3) pendingLyrics.delete(pendingLyrics.keys().next().value); // a TV has little memory
  el('screen').classList.add('words');
  if (!data.trackId || data.trackId !== mediaTrackId) return;
  const signature = JSON.stringify([data.trackId, data.status, data.lines, data.text]);
  if (signature === lyricsSignature) return;
  lyricsSignature = signature;
  lyricsData = data;
  lastLyricIndex = null;
  renderLyrics(true);
}

function fitLyricLines(nodes) {
  const window = el('lyricsWindow');
  let after = nodes.findLast(node => node.classList.contains('after'));
  let before = nodes.find(node => node.classList.contains('before'));
  if (window.scrollHeight <= window.clientHeight) return;
  if (after) { after.remove(); after = null; }
  if (window.scrollHeight <= window.clientHeight) return;
  if (before) { before.remove(); before = null; }
  const current = nodes.find(node => node.classList.contains('current'));
  if (!current) return;
  let size = parseFloat(getComputedStyle(current).fontSize);
  while (size > 18 && window.scrollHeight > window.clientHeight) {
    size -= 2;
    current.style.fontSize = `${size}px`;
  }
}

function renderLyrics(force) {
  if (!lyricsData) return;
  const status = lyricsData.status;
  if (status !== 'ready') {
    text('lyricsStatus', lyricStatus(status));
    el('lyricsWindow').replaceChildren();
    return;
  }
  text('lyricsStatus', '');
  const lines = Array.isArray(lyricsData.lines) ? lyricsData.lines : null;
  if (!lines) {
    const node = document.createElement('div');
    node.className = 'lyric-line plain';
    node.textContent = lyricsData.text || '';
    el('lyricsWindow').replaceChildren(node);
    return;
  }
  const now = finite(player.getCurrentTimeSec?.()) + .4; // a little early: reading takes a moment
  let index = -1;
  for (let i = 0; i < lines.length; i++) {
    if (Number(lines[i][0]) <= now) index = i;
    else break;
  }
  if (!force && index === lastLyricIndex) return;
  lastLyricIndex = index;
  const nodes = [], add = (kind, words) => {
    const node = document.createElement('div');
    node.className = `lyric-line ${kind}`;
    node.textContent = words || '♪';
    nodes.push(node);
  };
  if (index < 0) add('current', '♪'); // nobody sings yet
  for (let i = Math.max(0, index - 1); i <= Math.min(lines.length - 1, index + 2); i++) add(i === index ? 'current' : i < index ? 'before' : 'after', lines[i][1]);
  el('lyricsWindow').replaceChildren(...nodes);
  fitLyricLines(nodes);
}

// The round buttons are for fingers, not a TV remote.
function touchable() { return context.getDeviceCapabilities?.()?.touch_input_supported !== false; }

function drawButton(state) {
  const paused = state === 'PAUSED';
  el('play-pause').textContent = paused ? '▶' : '❚❚';
  el('play-pause').setAttribute('aria-label', paused ? 'Play' : 'Pause');
}

function drawProgress() {
  const time = finite(player.getCurrentTimeSec?.()), total = duration;
  text('elapsed', fmt(time));
  el('fill').style.width = `${total > 0 ? Math.min(100, time / total * 100) : 0}%`;
  if (lyricsData?.lines) renderLyrics(false);
  else if (lyricsData?.status === 'ready' && total > 0) {
    // Words without times roll by evenly, so the part being sung is about in view.
    const words = el('lyricsWindow'), part = Math.max(0, Math.min(1, (time / total - .1) / .8));
    words.scrollTop = (words.scrollHeight - words.clientHeight) * part;
  }
}

function showIdle() {
  clearInterval(clock);
  clock = null;
  clearInterval(lyricClock);
  lyricClock = null;
  lyricsOn = false;
  pendingLyrics.clear();
  clearLyrics();
  duration = 0;
  mediaTrackId = null;
  el('screen').classList.add('idle');
  el('art').removeAttribute('src');
  text('title', 'Ready');
  text('artist', '');
  text('album', '');
  text('elapsed', '0:00');
  text('duration', '0:00');
  text('queue', '');
  el('queue').replaceChildren();
  el('title').style.fontSize = '';
  el('fill').style.width = '0%';
  el('transport').hidden = true;
}

function showMedia(media) {
  if (!media) { showIdle(); return; }
  const id = media.customData?.trackId ?? null;
  if (id !== mediaTrackId) {
    clearLyrics(lyricsOn);
    mediaTrackId = id;
  }
  el('screen').classList.remove('idle');
  if (lyricsOn) el('screen').classList.add('words');
  el('transport').hidden = !touchable();
  const metadata = media.metadata || {}, custom = media.customData?.euphony || {};
  duration = finite(media.duration, finite(custom.duration));
  text('title', metadata.title || '');
  text('artist', metadata.artist || '');
  text('album', metadata.albumName || '');
  const art = metadata.images?.[0]?.url;
  if (art) el('art').src = art; else el('art').removeAttribute('src');
  text('duration', fmt(duration));
  applyExtras({ ...custom, title: metadata.title, artist: metadata.artist, album: metadata.albumName });
  drawButton(player.getPlayerState?.());
  drawProgress();
  const saved = pendingLyrics.get(id);
  if (saved) receiveLyrics(saved);
}

function updatePlayback() {
  const state = player.getPlayerState?.();
  if (state === 'IDLE' && !player.getMediaInformation?.()) { showIdle(); return; }
  drawButton(state);
  drawProgress();
  if (state === 'PLAYING') {
    if (!clock) clock = setInterval(drawProgress, 500);
    if (!lyricClock) lyricClock = setInterval(() => { if (player.getPlayerState?.() === 'PLAYING') renderLyrics(false); }, 200);
  } else {
    clearInterval(clock); clock = null;
    clearInterval(lyricClock); lyricClock = null;
  }
}

player.addEventListener(cast.framework.events.EventType.PLAYER_LOAD_COMPLETE, event => { showMedia(event.data?.media || player.getMediaInformation()); updatePlayback(); });
player.addEventListener(cast.framework.events.EventType.MEDIA_STATUS, () => { const media = player.getMediaInformation(); if (media) showMedia(media); else if (player.getPlayerState?.() === 'IDLE') showIdle(); updatePlayback(); });
el('like').addEventListener('click', () => send('like'));
el('previous').addEventListener('click', () => send('previous'));
el('play-pause').addEventListener('click', () => { if (player.getPlayerState?.() === 'PAUSED') player.play(); else player.pause(); });
el('next').addEventListener('click', () => send('skip'));
el('seek').addEventListener('click', event => { if (duration <= 0) return; const bounds = event.currentTarget.getBoundingClientRect(); player.seek(Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)) * duration); });
player.setMessageInterceptor(cast.framework.messages.MessageType.LOAD, request => { setTimeout(() => showMedia(request.media), 0); return request; });
context.start({ disableIdleTimeout: false });
