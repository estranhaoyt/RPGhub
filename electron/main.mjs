// Programa de desktop, um só para mestre e jogadores. O ecrã inicial pergunta o papel:
//  - mestre: arranca o servidor local dentro deste processo e mostra a área do mestre;
//  - jogador: NÃO arranca nada; liga-se ao servidor do mestre com um código «endereço:porta/segredo».
// A janela do jogador só pode navegar para o endereço do mestre e só tem o botão «sair da mesa».
import { parseAddress, parseShortCode } from './code.mjs';
import { announce, discover } from './discovery.mjs';
import { isGithubUrl, parseRepo, summarizeRelease } from './updater.mjs';
import { iconName } from './seasons.mjs';
import { spawn } from 'node:child_process';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.RPG_EMBEDDED = '1';
// O programa mudou de nome (RPG Gestor → RPGhub): quem já tinha definições guardadas continua com a pasta antiga.
try {
  const legacyData = path.join(app.getPath('appData'), 'RPG Gestor');
  if (fs.existsSync(legacyData)) app.setPath('userData', legacyData);
} catch { /* sem pasta antiga: usa a nova */ }
const here = path.dirname(fileURLToPath(import.meta.url));
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch {
    return {};
  }
}
function writeSettings(patch) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify({ ...readSettings(), ...patch }, null, 2));
}

// Preferências visuais guardadas na pasta de dados do programa: sobrevivem a reiniciar e a mudar de porta/endereço.
const PREF_KEYS = new Set(['appearance', 'styles', 'rpgstyle', 'stylepacks']);
const prefsFile = () => path.join(app.getPath('userData'), 'prefs.json');
function readPrefs() {
  try {
    return JSON.parse(fs.readFileSync(prefsFile(), 'utf8'));
  } catch {
    return {};
  }
}
ipcMain.on('prefs:get', (event, key) => {
  event.returnValue = PREF_KEYS.has(key) ? readPrefs()[key] ?? null : null;
});
ipcMain.on('prefs:set', (event, key, value) => {
  if (PREF_KEYS.has(key) && (value === null || (typeof value === 'string' && value.length < 600_000))) {
    try {
      fs.mkdirSync(path.dirname(prefsFile()), { recursive: true });
      const next = { ...readPrefs(), [key]: value };
      if (value === null) delete next[key];
      fs.writeFileSync(prefsFile(), JSON.stringify(next));
    } catch { /* sem disco: a preferência fica só nesta sessão */ }
  }
  event.returnValue = true;
});

// ---- Atualizações pelo GitHub (releases) ----
// O repositório vem de settings.json ("updateRepo") ou de package.json ("rpgUpdates.repo"). Só descarrega do GitHub.
function updateRepo() {
  let fromPackage;
  try {
    fromPackage = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8')).rpgUpdates?.repo;
  } catch { /* sem package.json: usa só as definições */ }
  return parseRepo(readSettings().updateRepo) ?? parseRepo(fromPackage);
}
let latestRelease = null;
let installing = false;

ipcMain.handle('update:check', async () => {
  const repo = updateRepo();
  if (!repo) return { error: 'As atualizações ainda não estão configuradas (falta o repositório do GitHub).', notConfigured: true, current: app.getVersion() };
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'rpg-gestor-updater' },
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 404) return { error: 'Ainda não há nenhuma versão publicada no GitHub (ou o repositório é privado).', current: app.getVersion() };
    if (!res.ok) return { error: `O GitHub respondeu ${res.status}. Tenta mais tarde.`, current: app.getVersion() };
    const summary = summarizeRelease(await res.json(), app.getVersion());
    latestRelease = summary.available ? summary : null;
    return summary;
  } catch {
    return { error: 'Não foi possível ligar ao GitHub. Verifica a internet.', current: app.getVersion() };
  }
});

ipcMain.handle('update:install', async (event) => {
  const rel = latestRelease;
  if (!rel?.available) return { error: 'Procura atualizações primeiro.' };
  if (!rel.asset) return { error: 'Esta versão não tem um ficheiro .exe. Abre a página da versão para a descarregar.', page: rel.page };
  if (installing) return { error: 'A atualização já está a decorrer.' };
  installing = true;
  try {
    const dir = path.join(app.getPath('userData'), 'updates');
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, `RPGhub-${rel.latest.replace(/[^\w.-]/g, '')}.exe`);
    const res = await fetch(rel.asset.url, { headers: { 'User-Agent': 'rpg-gestor-updater' }, redirect: 'follow' });
    if (!res.ok || !res.body || !isGithubUrl(res.url)) throw new Error('download');
    const total = Number(res.headers.get('content-length')) || rel.asset.size || 0;
    const out = fs.createWriteStream(target);
    let got = 0;
    let last = 0;
    for await (const chunk of res.body) {
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      if (total && Date.now() - last > 200) { last = Date.now(); event.sender.send('update:progress', Math.min(99, Math.round((got / total) * 100))); }
    }
    await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
    if (rel.asset.size && got !== rel.asset.size) throw new Error('tamanho');

    const current = process.env.PORTABLE_EXECUTABLE_FILE;
    if (process.platform === 'win32' && current && fs.existsSync(current)) {
      // O programa não se pode substituir enquanto corre: um pequeno script espera que ele feche, troca o ficheiro e volta a abri-lo.
      const bat = path.join(dir, 'atualizar.bat');
      fs.writeFileSync(bat, [
        '@echo off', 'set n=0', ':retry', 'ping 127.0.0.1 -n 3 >nul', `move /y "${target}" "${current}" >nul 2>&1`,
        'if errorlevel 1 (set /a n+=1 & if %n% LSS 20 goto retry)', `start "" "${current}"`, '(goto) 2>nul & del "%~f0"',
      ].join('\r\n'));
      spawn('cmd.exe', ['/c', bat], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      setTimeout(() => app.quit(), 300);
      return { ok: true, restarting: true };
    }
    shell.showItemInFolder(target);
    return { ok: true, restarting: false, file: target };
  } catch {
    return { error: 'O descarregamento falhou. Tenta outra vez.', page: rel.page };
  } finally {
    installing = false;
  }
});
ipcMain.handle('update:openPage', () => (latestRelease?.page && isGithubUrl(latestRelease.page) ? shell.openExternal(latestRelease.page) : undefined));

let started = null;
let win = null;
let startWin = null;
let mode = null; // 'host' | 'player'
let stopAnnounce = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null); // os menus são os da própria interface
    createStartWindow();
  });

  app.on('window-all-closed', () => app.quit());
  let stopping = false;
  app.on('before-quit', (event) => {
    if (stopping || !started) return;
    event.preventDefault();
    stopping = true;
    stopAnnounce?.();
    started.stop().catch(() => undefined).finally(() => app.exit(0));
  });
}

// Ícone da barra de tarefas: muda com a época do ano (Natal, Páscoa, S. João…). Definição "icone" em settings.json:
// "auto" (por omissão), "padrao" (nunca muda) ou o nome de uma época para a forçar (ex.: "halloween").
const iconsDir = path.join(here, 'icons');
let currentIcon = null;
function seasonIcon() {
  const file = path.join(iconsDir, `${iconName(readSettings().icone)}.png`);
  const img = nativeImage.createFromPath(fs.existsSync(file) ? file : path.join(iconsDir, 'padrao.png'));
  return img.isEmpty() ? undefined : img;
}
function applyIcon(w) {
  const img = currentIcon ?? (currentIcon = seasonIcon());
  if (img && w && !w.isDestroyed()) w.setIcon(img);
}
function refreshIcon() {
  currentIcon = seasonIcon();
  for (const w of BrowserWindow.getAllWindows()) applyIcon(w);
}
// Vira o ícone à meia-noite sem precisar de reiniciar (verifica de hora a hora).
setInterval(refreshIcon, 60 * 60 * 1000).unref();

function createStartWindow() {
  startWin = new BrowserWindow({
    width: 920,
    height: 760,
    resizable: true,
    backgroundColor: '#0c1014',
    title: 'RPGhub',
    icon: seasonIcon(),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'start-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  startWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  startWin.webContents.on('will-navigate', (event) => event.preventDefault());
  startWin.on('closed', () => {
    startWin = null;
    if (!win) app.quit();
  });
  // Corrige a janela sem foco de teclado (o campo fica com contorno ao clicar, mas as teclas não chegam).
  const grabKeyboard = () => {
    if (!startWin || startWin.isDestroyed()) return;
    startWin.blur();
    startWin.focus();
    startWin.webContents.focus();
  };
  startWin.webContents.once('did-finish-load', () => {
    grabKeyboard();
    setTimeout(grabKeyboard, 300);
  });
  startWin.on('focus', () => startWin?.webContents.focus());
  startWin.on('show', grabKeyboard);
  // Plano B: se a janela não entregar as teclas à página, o Electron reencaminha-as e a página escreve-as.
  startWin.webContents.on('before-input-event', (_event, input) => {
    if (input.type !== 'keyDown' || input.control || input.alt || input.meta) return;
    if (input.key === 'Backspace' || input.key.length === 1) startWin?.webContents.send('start:key', input.key);
  });
  void startWin.loadFile(path.join(here, 'start.html'));
}

function showStart() {
  if (startWin) {
    startWin.show();
    startWin.focus();
  } else createStartWindow();
}

function createWindow(url, preloadFile) {
  const origin = new URL(url).origin;
  win = new BrowserWindow({
    width: 1500,
    height: 920,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#0c1014',
    title: 'RPGhub',
    icon: seasonIcon(),
    show: false,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, preloadFile), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url) && !url.startsWith(origin)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(origin)) {
      event.preventDefault();
      if (/^https?:/i.test(url)) void shell.openExternal(url);
    }
  });
  // Sair com alterações por guardar: a interface avisa com beforeunload; aqui transformamos isso numa pergunta.
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Ficar', 'Sair sem guardar'],
      defaultId: 0,
      cancelId: 0,
      title: 'Alterações por guardar',
      message: 'Tens alterações por guardar. Se saíres, perdem-se.',
    });
    if (choice === 1) event.preventDefault();
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    }
  });
  win.on('closed', () => {
    win = null;
    if (mode === 'player') {
      mode = null;
      showStart(); // fechar a mesa do jogador volta ao início
    }
  });
  void win.loadURL(url);
}

const rememberAddress = (addr) => {
  const list = [addr, ...(readSettings().recentHosts ?? []).filter((a) => a !== addr)].slice(0, 5);
  writeSettings({ recentHosts: list });
};

ipcMain.handle('start:recent', () => readSettings().recentHosts ?? []);

ipcMain.handle('start:host', async () => {
  try {
    const { startServer } = await import('../dist-server/main.js');
    const dir = readSettings().workspaceDir;
    started = await startServer(dir ? ['--dir', dir] : [], { distDir: path.join(here, '..', 'dist'), quiet: true });
  } catch (error) {
    dialog.showErrorBox('Não foi possível arrancar', String(error?.stack ?? error));
    app.quit();
    return;
  }
  mode = 'host';
  stopAnnounce = announce(() => started.port);
  createWindow(started.gmUrl, 'preload.cjs');
  startWin?.removeAllListeners('closed');
  startWin?.close();
  startWin = null;
});

const hello = async (origin) => {
  try {
    const res = await fetch(`${origin}/live/hello`, { signal: AbortSignal.timeout(3000) });
    const data = await res.json();
    return data?.app === 'rpg-gestor' ? data : null;
  } catch {
    return null;
  }
};

ipcMain.handle('start:paste', async () => {
  try {
    const text = await clipboard.readText(); // texto ou promessa, conforme a versão do Electron
    return String(text ?? '').slice(0, 300);
  } catch {
    return '';
  }
});

// Mesas na mesma rede: pergunta por UDP e confirma cada uma com /live/hello (nome da campanha e se aceita jogadores).
ipcMain.handle('start:discover', async () => {
  const found = await discover();
  const tables = await Promise.all(
    found.map(async (t) => {
      const info = await hello(`http://${t.host}:${t.port}`);
      return info ? { host: t.host, port: t.port, address: `${t.host}:${t.port}`, name: t.name, campaign: info.campaignName || '', sharing: !!info.sharing } : null;
    }),
  );
  const list = tables.filter(Boolean);
  // A mesma máquina responde pelo endereço de rede e pelo local: mostra só o de rede.
  return list.filter((t) => t.host !== '127.0.0.1' || !list.some((o) => o !== t && o.port === t.port && o.name === t.name));
});

ipcMain.handle('start:join', async (_event, address, rawCode) => {
  const code = parseShortCode(rawCode);
  if (!code) return { error: 'Escreve o código que o mestre te deu (6 letras e números).' };
  const target = parseAddress(address);
  if (!target) return { error: 'Escolhe uma mesa da lista ou escreve o endereço do mestre (ex.: 192.168.1.20:5177).' };
  const info = await hello(target.origin);
  if (!info) return { error: `Não consegui ligar a ${target.host}:${target.port}. Confirma que o mestre tem a mesa aberta e que estão na mesma rede (ou VPN).` };
  if (!info.sharing) return { error: 'O mestre ainda não abriu a mesa aos jogadores. Pede-lhe que ligue «Aceitar jogadores».' };
  rememberAddress(`${target.host}:${target.port}`);
  mode = 'player';
  createWindow(`${target.origin}/join/${encodeURIComponent(code)}`, 'player-preload.cjs');
  startWin?.removeAllListeners('closed');
  startWin?.close();
  startWin = null;
  return { ok: true };
});

ipcMain.handle('player:leave', () => {
  if (mode !== 'player') return;
  win?.close(); // o evento «closed» volta ao ecrã inicial
});

ipcMain.handle('rpg:openFolder', () => (started ? shell.openPath(started.root) : undefined));
ipcMain.handle('rpg:fullscreen', () => win?.setFullScreen(!win.isFullScreen()));
ipcMain.handle('rpg:quit', () => app.quit());
ipcMain.handle('rpg:changeFolder', async () => {
  const result = await dialog.showOpenDialog(win, {
    title: 'Escolhe a pasta dos ficheiros (sistemas, campanhas, mapas)',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: started?.root,
  });
  if (result.canceled || !result.filePaths[0]) return;
  writeSettings({ workspaceDir: result.filePaths[0] });
  app.relaunch();
  app.quit();
});
