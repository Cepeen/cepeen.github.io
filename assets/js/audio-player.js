// Fixed audioplayer
'use strict';
const playerBase = 'https://lastfmfiddler.tomektomasik.pl';
var current_track = new Audio();
current_track.crossOrigin = 'anonymous';
var playlist = [], track_index = 0, analyser_index = 0;
var isPlaying = false, isRandom = false;
var audioCtx = new (window.AudioContext || window.webkitAudioContext)();
var source = audioCtx.createMediaElementSource(current_track);
var analyser = audioCtx.createAnalyser();
var gainNode = audioCtx.createGain();
var eqSettings = [
  { freq: 125, type: "lowshelf", Q: 0.100 }, 
  { freq: 250, type: "peaking", Q: 0.1 },   
  { freq: 500, type: "peaking", Q: 0.3 },   
  { freq: 1000, type: "peaking", Q: 0.3 },  
  { freq: 1500, type: "peaking", Q: 0.5 }, 
  { freq: 2000, type: "peaking", Q: 0.5 },   
  { freq: 4000, type: "peaking", Q: 0.5 }, 
  { freq: 5500, type: "peaking", Q: 0.2 },   
  { freq: 8000, type: "peaking", Q: 0.1 },  
  { freq: 16000, type: "highshelf", Q: 2.707 } 
];

// First EQ
var filters = eqSettings.map(({type, freq, Q}) => {
  const filter = audioCtx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  if (type === 'peaking') filter.Q.value = Q;
  return filter;
});
filters.reduce((input, filter) => input.connect(filter), source)
  .connect(analyser).connect(gainNode).connect(audioCtx.destination);
analyser.fftSize = 4096;
analyser.smoothingTimeConstant = 0.8;

var btn_playpause, slider_volume, slider_seek, track_playing, track_name,
    track_artist, current_time, total_duration;
let playlistRequest, playVersion = 0, activeTrack, animationFrameId = null;
const eqControls = new Map();

function playerText(el, value) {
  if (el) el.textContent = value;
}

// gain slider
function setGain() {
  if (!slider_volume) return;
  const min = Number(slider_volume.min || 0);
  const max = Number(slider_volume.max || 100);
  if (!(max > min)) return;
  const fraction = (slider_volume.valueAsNumber - min) / (max - min);
  if (!Number.isFinite(fraction)) return;
  const level = Math.min(1, Math.max(0, fraction));
  const now = audioCtx.currentTime;
  const gain = gainNode.gain;
  gain.cancelScheduledValues(now);
  if (current_track.paused) gain.setValueAtTime(level, now);
  else {
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(level, now + 0.012);
  }
  slider_volume.setAttribute('aria-valuetext', Math.round(level * 100) + '%');
}

function bindVolume() {
  if (!slider_volume) return;
  slider_volume.oninput = setGain;
  slider_volume.onchange = setGain;
  setGain();
}

async function fetchPlaylist(directory = 'recent') {
  playlistRequest?.abort();
  const request = new AbortController();
  playlistRequest = request;
  try {
    const response = await fetch(playerBase + '/playlist/' + encodeURIComponent(directory),
      {signal: request.signal});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const tracks = await response.json();
    if (request.signal.aborted) return;
    if (!Array.isArray(tracks) || !tracks.length ||
        !tracks.every(t => typeof t?.music === 'string' && t.music.trim())) {
      throw new Error('Pusta lub błędna playlista');
    }
    playlist = tracks;
    generateTrackButtons();
    loadTrack(0);
  } catch (error) {
    if (request.signal.aborted) return;
    console.error('Błąd playlisty:', error);
    if (!activeTrack) playerText(track_playing, 'Nie udało się wczytać playlisty');
  }
}

function selectPlayerTrack(track, label) {
  pauseTrack();
  reset();
  activeTrack = track;
  current_track.src = track.music;
  current_track.load();
  playerText(track_name, track.name || '');
  playerText(track_artist, track.artist || '');
  playerText(track_playing, label);
}

function loadTrack(index = track_index) {
  index = Number(index);
  if (!Number.isInteger(index) || !playlist[index]) return false;
  track_index = index;
  selectPlayerTrack(playlist[index], 'Tune ' + (index + 1) + ' of ' + playlist.length);
  return true;
}

function playTrackFromServer(trackName) {
  if (!trackName) return;
  playlistRequest?.abort();
  const index = playlist.findIndex(t => t.name === trackName);
  if (index >= 0) loadTrack(index);
  else {
    track_index = -1;
    selectPlayerTrack({
      name: trackName, artist: 'Tomek Tomasik',
      music: playerBase + '/all/' + encodeURIComponent(trackName) + '.mp3'
    }, 'Playing: ' + trackName);
  }
  return playTrack();
}

function forcePlay(event) {
  const button = event.target.closest('button');
  if (!button) return;
  const index = button.dataset.index ?? playlist.findIndex(t => String(t.id) === button.id);
  if (loadTrack(index)) return playTrack();
}

function generateTrackButtons() {
  const container = document.querySelector('.buttons-container');
  if (!container) return;
  container.replaceChildren();
  playlist.forEach((track, index) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'listButton';
    if (track.id != null) button.id = String(track.id);
    button.dataset.index = index;
    button.textContent = track.name;
    button.ondblclick = forcePlay;
    button.onclick = event => {
      if (event.detail === 0 || event.pointerType === 'touch') forcePlay(event);
    };
    item.append(button);
    container.append(item);
  });
}

function syncPlayer(playing) {
  isPlaying = playing;
  if (btn_playpause) btn_playpause.innerHTML =
    '<i class="fa fa-' + (playing ? 'pause' : 'play') + '-circle fa-3x"></i>';
  if (playing && animationFrameId === null) drawAnalyser(analyser_index);
  if (!playing) stopAnalyser();
}

async function playTrack() {
  if (!current_track.src) return;
  const version = ++playVersion;
  try {
    await Promise.all([audioCtx.resume(), current_track.play()]);
    if (version === playVersion && !current_track.paused) syncPlayer(true);
  } catch (error) {
    if (version !== playVersion) return;
    pauseTrack();
    console.error('Błąd odtwarzania:', error);
    playerText(track_playing, 'Nie udało się odtworzyć utworu');
  }
}

function pauseTrack() {
  playVersion++;
  current_track.pause();
  syncPlayer(false);
}

function playpauseTrack() {
  return current_track.paused ? playTrack() : pauseTrack();
}

// controls

function repeatTrack() {
  if (!current_track.src) return;
  pauseTrack();
  reset();
  current_track.load();
  return playTrack();
}

function nextTrack() {
  const n = playlist.length;
  if (!n) return;
  const step = isRandom && n > 1 ? 1 + Math.floor(Math.random() * (n - 1)) : 1;
  if (loadTrack((track_index + step) % n)) return playTrack();
}

function prevTrack() {
  const n = playlist.length;
  if (n && loadTrack(track_index <= 0 ? n - 1 : track_index - 1)) return playTrack();
}

function randomTrack() { isRandom ? pauseRandom() : playRandom(); }
function playRandom() { setPlayerRandom(true); }
function pauseRandom() { setPlayerRandom(false); }
function setPlayerRandom(enabled) {
  isRandom = enabled;
  const button = document.querySelector('.mplayer .random-track');
  if (!button) return;
  button.setAttribute('aria-pressed', String(enabled));
  const label = enabled ? 'Shuffle on' : 'Shuffle off';
  button.title = label;
  const icon = button.querySelector('i, svg');
  if (icon) icon.setAttribute('title', label);
  for (const el of [button, icon].filter(Boolean)) {
    el.classList.toggle('randomActive', enabled);
    if (enabled) {
      if (el.dataset.playerColor === undefined) el.dataset.playerColor = el.style.color;
      el.style.color = '#18ad72';
    } else if (el.dataset.playerColor !== undefined) {
      el.style.color = el.dataset.playerColor;
      delete el.dataset.playerColor;
    }
  }
}

function reset() {
  playerText(current_time, '00:00');
  playerText(total_duration, '00:00');
  if (slider_seek) slider_seek.value = 0;
}

function seekTo() {
  const duration = current_track.duration;
  if (!slider_seek || !Number.isFinite(duration) || duration <= 0) return;
  current_track.currentTime = duration * Number(slider_seek.value) / (Number(slider_seek.max) || 100);
}

function setUpdate() {
  const {duration, currentTime} = current_track;
  if (!Number.isFinite(duration) || duration <= 0) return;
  const format = seconds => [Math.floor(seconds / 60), Math.floor(seconds % 60)]
    .map(v => String(v).padStart(2, '0')).join(':');
  if (slider_seek) slider_seek.value = currentTime / duration * (Number(slider_seek.max) || 100);
  playerText(current_time, format(currentTime));
  playerText(total_duration, format(duration));
}

function downloadFile() {
  if (!activeTrack) return;
  const url = new URL(activeTrack.music, document.baseURI);
  let name = activeTrack.name || 'track';
  const file = url.pathname.split('/').pop();
  if (/\.mp3$/i.test(file)) {
    try { name = decodeURIComponent(file); } catch { name = file; }
  }
  if (!/\.mp3$/i.test(name)) name += '.mp3';
  const link = document.createElement('a');
  link.href = playerBase + '/download/all/' + encodeURIComponent(name);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

function stopAnalyser() {
  if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
  animationFrameId = null;
}
function drawBarsAnalyser() { drawAnalyser(0); }
function drawOscAnalyser() { drawAnalyser(1); }

function drawAnalyser(index = analyser_index) {
  stopAnalyser();
  analyser_index = Number(index) === 1 ? 1 : 0;
  const canvas = document.getElementById('canvas');
  const ctx = canvas?.getContext('2d');
  if (!ctx) return;
  const w = canvas.width = window.innerWidth;
  const h = canvas.height = Math.round(window.innerHeight / 2);
  if (current_track.paused) return;

  const wave = analyser_index === 1;
  const data = new Uint8Array(wave ? analyser.fftSize : analyser.frequencyBinCount);
  const nyquist = audioCtx.sampleRate / 2;
  const count = 100;
  const indices = Array.from({length: count}, (_, i) =>
    Math.min(data.length - 1, Math.round(40 * (nyquist / 40) ** (i / count) * data.length / nyquist)));
  const colors = indices.map((_, i) => {
    const red = Math.round(255 * i / (count - 1));
    return 'rgb(' + red + ',0,' + Math.max(0, 55 - red) + ')';
  });

  function draw() {
    animationFrameId = null;
    if (current_track.paused) return;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    if (wave) {
      analyser.getByteTimeDomainData(data);
      ctx.strokeStyle = '#f00';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < data.length; i++) {
        const y = data[i] * h / 256;
        if (!i) ctx.moveTo(0, y);
        else ctx.lineTo(i * w / (data.length - 1), y);
      }
      ctx.stroke();
    } else {
      analyser.getByteFrequencyData(data);
      indices.forEach((k, i) => {
        const center = data[k];
        const value = ((data[k - 1] ?? center) + center + (data[k + 1] ?? center)) / 3;
        const height = value * h * 0.6 / 255;
        ctx.fillStyle = colors[i];
        ctx.fillRect(i * w / count, h - height, w / count, height);
      });
    }
    animationFrameId = requestAnimationFrame(draw);
  }
  draw();
}

var keys = {37: 1, 38: 1, 39: 1, 40: 1};

function preventDefault(e) {
  e.preventDefault();
}

function preventDefaultForScrollKeys(e) {
  if (keys[e.keyCode]) {
    preventDefault(e);
    return false;
  }
}

var supportsPassive = false;
try {
  window.addEventListener("test", null, Object.defineProperty({}, 'passive', {
    get: function () { supportsPassive = true; } 
  }));
} catch(e) {}

var wheelOpt = supportsPassive ? { passive: false } : false;
var wheelEvent = 'onwheel' in document.createElement('div') ? 'wheel' : 'mousewheel';


function disableScroll() {
  window.addEventListener('DOMMouseScroll', preventDefault, false); 
  window.addEventListener(wheelEvent, preventDefault, wheelOpt); 
  window.addEventListener('touchmove', preventDefault, wheelOpt); 
  window.addEventListener('keydown', preventDefaultForScrollKeys, false);
}


function enableScroll() {
  window.removeEventListener('DOMMouseScroll', preventDefault, false);
  window.removeEventListener(wheelEvent, preventDefault, wheelOpt); 
  window.removeEventListener('touchmove', preventDefault, wheelOpt);
  window.removeEventListener('keydown', preventDefaultForScrollKeys, false);
}


let isScrollEnabled = true;

function toggleScroll() {
    if (isScrollEnabled) {
        disableScroll();
    } else {
        enableScroll();
    }
    isScrollEnabled = !isScrollEnabled;
}

function toggleEqualizer() {
  const panel = document.querySelector('.equalizer');
  if (!panel) return;
  panel.classList.toggle('active');
  handleResize();
}

function handleResize() {
  const panel = document.querySelector('.equalizer');
  const info = document.querySelector('.minfo');
  if (window.innerWidth < 1400) panel?.classList.remove('active');
  if (panel && info) info.style.marginTop = panel.classList.contains('active') ? '200px' : '0px';
  if (!current_track.paused) drawAnalyser(analyser_index);
}

function resetEq() {
  eqControls.forEach(restore => restore());
}

function setupPlayerEQ() {
  filters.forEach((filter, index) => {
    const slider = document.getElementById('eq-' + eqSettings[index].freq);
    if (!slider) return;
    const initial = slider.value;
    const output = document.createElement('output');
    output.setAttribute('for', slider.id);
    slider.parentNode.append(output);
    function update() {
      output.value = slider.value;
      filter.gain.setTargetAtTime(Number(slider.value), audioCtx.currentTime, 0.015);
    }
    function restore() {
      slider.value = initial;
      update();
    }
    eqControls.set(slider, restore);
    slider.addEventListener('input', update);
    slider.addEventListener('dblclick', restore);
    update();
  });
}

function initMusicPlayer() {
  const find = selector => document.querySelector('.mplayer ' + selector);
  btn_playpause = find('.playpause-track');
  slider_volume = find('.slider_volume');
  slider_seek = find('.slider_seek');
  track_playing = find('.now-playing');
  track_name = find('.track-name');
  track_artist = find('.track-artist');
  current_time = find('.current-time');
  total_duration = find('.total-duration');

  // one click one action
  function bindClick(selector, callback) {
    const el = find(selector);
    if (el) el.onclick = callback;
  }
  bindClick('.repeat-track', repeatTrack);
  bindClick('.random-track', randomTrack);
  bindClick('.bars', drawBarsAnalyser);
  bindClick('.osciloscope', drawOscAnalyser);
  bindClick('.download', downloadFile);
  bindClick('.downloadss', downloadFile);
  bindClick('.toggle-equalizer', toggleEqualizer);

  bindClick('.playpause-track', playpauseTrack);
  bindClick('.next-track', nextTrack);
  bindClick('.prev-track', prevTrack);
  bindClick('#recentPlaylistBtn', () => fetchPlaylist('recent'));
  bindClick('#allPlaylistBtn', () => fetchPlaylist('all'));
  bindClick('#scrollButton', toggleScroll);
  bindClick('#resetequalizerbtn', resetEq);
  if (slider_seek) {
    slider_seek.min = '0';
    slider_seek.onchange = seekTo;
  }
  bindVolume();
  setPlayerRandom(false);

  setupPlayerEQ();
  window.addEventListener('resize', handleResize);
  handleResize();
  current_track.addEventListener('timeupdate', setUpdate);
  current_track.addEventListener('loadedmetadata', setUpdate);
  current_track.addEventListener('ended', () => {
    if (current_track.ended) nextTrack();
  });
  current_track.addEventListener('pause', () => {
    if (current_track.paused) syncPlayer(false);
  });
  current_track.addEventListener('error', () => {
    if (!current_track.error) return;
    syncPlayer(false);
    playerText(track_playing, 'Błąd pliku audio');
    console.error('Audio:', current_track.error);
  });
  fetchPlaylist('recent');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initMusicPlayer, {once: true});
} else {
  initMusicPlayer();
}