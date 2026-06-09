const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

let koffi = null;
try { koffi = require('koffi'); } catch { koffi = null; }

const DLL_DIR = path.join(__dirname, '..', 'dlls');
const USER_DIR = path.join(__dirname, '..', '1');
const USER_X64_DIR = path.join(USER_DIR, 'x64');

// ================ Shared DLL search ================
function findLib(dirs, name) {
  for (const d of dirs) {
    const p = path.join(d, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}
const searchDirs = () => [USER_X64_DIR, USER_DIR, DLL_DIR].filter(fs.existsSync);
const findLibvlcPath = () => findLib(searchDirs(), 'libvlc.dll');
const findLibmpvPath  = () => findLib(searchDirs(), 'libmpv-2.dll');

// ================ VLC Player module ================
const VlcPlayer = {
  _lib: null,
  _inst: null,
  _player: null,
  running: false,

  init() {
    if (this._lib || !koffi) return this._lib !== null;
    const p = findLibvlcPath();
    if (!p) return false;
    try {
      const lib = koffi.load(p);
      this._lib = {
        _new: lib.func('libvlc_new', 'void*', ['int', 'void*']),
        release: lib.func('libvlc_release', 'void', ['void*']),
        media_new: lib.func('libvlc_media_new_location', 'void*', ['void*', 'string']),
        player_new: lib.func('libvlc_media_player_new_from_media', 'void*', ['void*']),
        play: lib.func('libvlc_media_player_play', 'int', ['void*']),
        stop: lib.func('libvlc_media_player_stop', 'void', ['void*']),
        pause: lib.func('libvlc_media_player_pause', 'void', ['void*']),
        set_volume: lib.func('libvlc_audio_set_volume', 'int', ['void*', 'int']),
        get_volume: lib.func('libvlc_audio_get_volume', 'int', ['void*']),
        is_playing: lib.func('libvlc_media_player_is_playing', 'int', ['void*']),
        player_release: lib.func('libvlc_media_player_release', 'void', ['void*']),
        media_release: lib.func('libvlc_media_release', 'void', ['void*']),
        media_player_set_media: lib.func('libvlc_media_player_set_media', 'void', ['void*', 'void*']),
        errmsg: lib.func('libvlc_errmsg', 'string', []),
      };
      return true;
    } catch (e) { console.error('VLC init:', e.message); return false; }
  },

  play(url) {
    if (!this._lib && !this.init()) return { status: 'error', message: 'libvlc.dll not found' };
    try {
      this._inst = this._lib._new(0, null);
      if (!this._inst) return { status: 'error', message: 'libvlc_new failed' };
      const media = this._lib.media_new(this._inst, url);
      if (!media) return { status: 'error', message: 'libvlc_media_new_location failed' };
      this._player = this._lib.player_new(media);
      this._lib.media_release(media);
      if (!this._player) return { status: 'error', message: 'libvlc_media_player_new_from_media failed' };
      this._lib.play(this._player);
      this._lib.set_volume(this._player, 100);
      this.running = true;
      return { status: 'ok', player: 'vlc', method: 'libvlc' };
    } catch (e) { return { status: 'error', message: `VLC: ${e.message}` }; }
  },

  stop() {
    if (this._player) { try { this._lib.stop(this._player); this._lib.player_release(this._player); } catch {} this._player = null; }
    if (this._inst) { try { this._lib.release(this._inst); } catch {} this._inst = null; }
    this.running = false;
  },

  pause() {
    if (!this._player) return { status: 'error', message: 'VLC not playing' };
    try { this._lib.pause(this._player); return { status: 'ok' }; }
    catch (e) { return { status: 'error', message: e.message }; }
  },

  volume(level) {
    if (!this._player) return { status: 'error', message: 'VLC not playing' };
    try { this._lib.set_volume(this._player, Math.max(0, Math.min(200, level))); return { status: 'ok' }; }
    catch (e) { return { status: 'error', message: e.message }; }
  },

  getVolume() {
    if (!this._player) return 0;
    try { return this._lib.get_volume(this._player); } catch { return 0; }
  },

  isPlaying() {
    if (!this._player) return false;
    try { return this._lib.is_playing(this._player) !== 0; } catch { return false; }
  },

  status() {
    return { running: this.isPlaying(), player: 'vlc', method: 'libvlc', volume: this.getVolume() };
  },
};

// ================ MPV Player module ================
const MpvPlayer = {
  _lib: null,
  _handle: null,
  running: false,

  init() {
    if (this._lib || !koffi) return this._lib !== null;
    const p = findLibmpvPath();
    if (!p) return false;
    try {
      const lib = koffi.load(p);
      this._lib = {
        create: lib.func('mpv_create', 'void*', []),
        init: lib.func('mpv_initialize', 'int', ['void*']),
        cmd: lib.func('mpv_command_string', 'int', ['void*', 'string']),
        set_opt: lib.func('mpv_set_option_string', 'int', ['void*', 'string', 'string']),
        get_prop: lib.func('mpv_get_property_string', 'string', ['void*', 'string']),
        free: lib.func('mpv_free', 'void', ['void*']),
        destroy: lib.func('mpv_terminate_destroy', 'void', ['void*']),
        err: lib.func('mpv_error_string', 'string', ['int']),
      };
      return true;
    } catch (e) { console.error('MPV init:', e.message); return false; }
  },

  _cmd(str) {
    if (!this._handle) return -1;
    return this._lib.cmd(this._handle, str);
  },

  play(url) {
    if (!this._lib && !this.init()) return { status: 'error', message: 'libmpv-2.dll not found' };
    try {
      this._handle = this._lib.create();
      if (!this._handle) return { status: 'error', message: 'mpv_create failed' };
      this._lib.set_opt(this._handle, 'user-agent', 'Lavf53.32.100');
      this._lib.set_opt(this._handle, 'keep-open', 'yes');
      this._lib.set_opt(this._handle, 'force-window', 'yes');
      this._lib.set_opt(this._handle, 'volume', '100');
      const r = this._lib.init(this._handle);
      if (r < 0) { const m = this._lib.err(r); this.destroy(); return { status: 'error', message: `mpv_initialize: ${m}` }; }
      const cr = this._cmd(`loadfile "${url.replace(/"/g, '\\"')}"`);
      if (cr < 0) { const m = this._lib.err(cr); return { status: 'error', message: `mpv loadfile: ${m}` }; }
      this.running = true;
      return { status: 'ok', player: 'mpv', method: 'libmpv' };
    } catch (e) { return { status: 'error', message: `MPV: ${e.message}` }; }
  },

  stop() {
    if (this._handle) {
      try { this._cmd('stop'); } catch {}
      try { this._lib.destroy(this._handle); } catch {}
      this._handle = null;
    }
    this.running = false;
  },

  pause() {
    if (!this._handle) return { status: 'error', message: 'MPV not playing' };
    try { const r = this._cmd('cycle pause'); return r >= 0 ? { status: 'ok' } : { status: 'error', message: this._lib.err(r) }; }
    catch (e) { return { status: 'error', message: e.message }; }
  },

  volume(level) {
    if (!this._handle) return { status: 'error', message: 'MPV not playing' };
    try { const r = this._cmd(`set volume ${Math.max(0, Math.min(200, level))}`); return r >= 0 ? { status: 'ok' } : { status: 'error', message: this._lib.err(r) }; }
    catch (e) { return { status: 'error', message: e.message }; }
  },

  getVolume() {
    if (!this._handle) return 0;
    try {
      const v = this._lib.get_prop(this._handle, 'volume');
      if (v) { const n = parseInt(v); this._lib.free(v); return isNaN(n) ? 0 : n; }
      return 0;
    } catch { return 0; }
  },

  status() {
    return { running: this.running, player: 'mpv', method: 'libmpv', volume: this.getVolume() };
  },
};

// ================ PUBLIC API ================
function getPlayer(type) {
  const t = (type || '').toLowerCase();
  if (t.includes('vlc') || t.includes('libvlc')) return VlcPlayer;
  if (t.includes('mpv') || t.includes('libmpv')) return MpvPlayer;
  return null;
}

function play(url, playerType) {
  const p = getPlayer(playerType);
  if (!p) return { status: 'error', message: `Unknown player: ${playerType}` };
  return p.play(url);
}

function stop(playerType) {
  const p = getPlayer(playerType);
  if (p) { p.stop(); return { status: 'ok' }; }
  return { status: 'error', message: `Unknown player: ${playerType}` };
}

function stopAll() {
  VlcPlayer.stop();
  MpvPlayer.stop();
}

function pause(playerType) {
  const p = getPlayer(playerType);
  if (!p) return { status: 'error', message: `Unknown player: ${playerType}` };
  return p.pause();
}

function volume(playerType, level) {
  const p = getPlayer(playerType);
  if (!p) return { status: 'error', message: `Unknown player: ${playerType}` };
  return p.volume(level);
}

function status(playerType) {
  const p = getPlayer(playerType);
  if (!p) return { running: false };
  return p.status();
}

function detect() {
  const players = [];
  const vl = findLibvlcPath();
  const mp = findLibmpvPath();
  if (vl) players.push(vl);
  if (mp) players.push(mp);
  return players;
}

module.exports = { play, stop, stopAll, pause, volume, status, detect };
