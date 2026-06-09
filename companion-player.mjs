// Stalker UI - Companion Player
// Run this alongside the web app: node companion-player.mjs
// Listens on port 9120 for play commands from the PortalConfig page.
// Launches any configured external player (VLC, MPV, MPV.NET, etc.)

import http from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const PORT = 9120;
let playerProcess = null;
let currentUrl = null;

function stopPlayer() {
  if (playerProcess) {
    try { playerProcess.kill(); } catch {}
    playerProcess = null;
  }
  currentUrl = null;
}

function launchPlayer(exePath, streamUrl) {
  stopPlayer();
  const userAgent = 'Lavf53.32.100';
  playerProcess = spawn(exePath, [streamUrl, `:http-user-agent=${userAgent}`], {
    stdio: 'ignore',
    detached: false,
  });
  currentUrl = streamUrl;
  const name = exePath.split('\\').pop().split('/').pop() || exePath;
  return `${name} launched`;
}

function parseQuery(str) {
  const params = {};
  if (!str) return params;
  for (const part of str.split('&')) {
    const [k, v] = part.split('=').map(decodeURIComponent);
    if (k) params[k] = (v !== undefined) ? v : '';
  }
  return params;
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const params = parseQuery(url.search.slice(1));
  const path = url.pathname;

  if (path === '/play' && params.url) {
    const exePath = params.player || 'vlc';
    const result = launchPlayer(exePath, params.url);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', message: result }));
  } else if (path === '/stop') {
    stopPlayer();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', message: 'Player stopped' }));
  } else if (path === '/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      running: !!playerProcess,
      url: currentUrl,
    }));
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, () => {
  console.log(`Companion player listening on http://localhost:${PORT}`);
  console.log(`  GET /play?player=PATH&url=URL  - Launch player with URL`);
  console.log(`  GET /stop                      - Stop playback`);
  console.log(`  GET /status                    - Check status`);
});
