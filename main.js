const { app, BaseWindow, WebContentsView, ipcMain, Menu, session } = require('electron');
const fs = require('fs');
const path = require('path');

const HOME = 'https://duckduckgo.com/';
const TOP = 112; // height of tabs + toolbar + bookmarks in ui.html
let win, ui, tabs = [], active = null, nextId = 1, bookmarks = [], fullscreen = false;
const file = () => path.join(app.getPath('userData'), 'bookmarks.json');
const isWeb = (u) => /^(https?:|about:blank)/i.test(u);
const current = () => tabs.find((t) => t.id === active);
const wc = () => current().view.webContents;

function toURL(text) {
  const s = text.trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (/^localhost(:\d+)?(\/|$)/.test(s)) return 'http://' + s;
  if (/^[^\s]+\.[^\s]{2,}$/.test(s)) return 'https://' + s;
  return HOME + '?q=' + encodeURIComponent(s);
}

function send() {
  if (!current() || ui.webContents.isDestroyed()) return;
  const h = wc().navigationHistory;
  ui.webContents.send('state', {
    active, bookmarks,
    tabs: tabs.map((t) => ({ id: t.id, title: t.view.webContents.getTitle() || 'New tab' })),
    url: wc().getURL(), loading: wc().isLoading(),
    back: h.canGoBack(), forward: h.canGoForward()
  });
}

function layout() {
  const { width, height } = win.getContentBounds();
  ui.setBounds({ x: 0, y: 0, width, height });
  const top = fullscreen ? 0 : TOP;
  if (current()) current().view.setBounds({ x: 0, y: top, width, height: height - top });
}

function show(id) {
  active = id;
  tabs.forEach((t) => t.view.setVisible(t.id === id));
  layout();
  send();
}

function newTab(url = HOME) {
  const view = new WebContentsView({ webPreferences: { sandbox: true } });
  const tab = { id: nextId++, view };
  const c = view.webContents;
  view.setBackgroundColor('#ffffff');
  tabs.push(tab);
  win.contentView.addChildView(view);
  ['page-title-updated', 'did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading']
    .forEach((e) => c.on(e, send));
  c.on('will-navigate', (e, u) => { if (!isWeb(u)) e.preventDefault(); });
  c.on('enter-html-full-screen', () => { fullscreen = true; layout(); });
  c.on('leave-html-full-screen', () => { fullscreen = false; layout(); });
  c.setWindowOpenHandler(({ url }) => { if (isWeb(url)) newTab(url); return { action: 'deny' }; });
  c.loadURL(url).catch(() => {});
  show(tab.id);
}

function closeTab(id) {
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const [t] = tabs.splice(i, 1);
  win.contentView.removeChildView(t.view);
  t.view.webContents.close();
  if (!tabs.length) return win.close();
  show(id === active ? tabs[Math.max(0, i - 1)].id : active);
}

const actions = {
  new: () => { newTab(); focusBar(); },
  close: (id) => closeTab(id || active),
  select: (id) => show(id),
  go: (text) => { if (text.trim()) wc().loadURL(toURL(text)).catch(() => {}); },
  back: () => wc().navigationHistory.goBack(),
  forward: () => wc().navigationHistory.goForward(),
  reload: () => (wc().isLoading() ? wc().stop() : wc().reload()),
  bookmark: () => {
    const url = wc().getURL();
    const i = bookmarks.findIndex((b) => b.url === url);
    if (i >= 0) bookmarks.splice(i, 1);
    else bookmarks.push({ url, title: wc().getTitle() || url });
    fs.writeFileSync(file(), JSON.stringify(bookmarks));
    send();
  }
};

function focusBar() {
  ui.webContents.focus();
  ui.webContents.send('focus');
}

app.whenReady().then(() => {
  try { bookmarks = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch {}
  // Websites get no camera, mic, location or notification access in this version
  session.defaultSession.setPermissionRequestHandler((_c, p, cb) => cb(p === 'fullscreen'));
  const key = (accelerator, fn) => ({ label: accelerator, accelerator, click: fn });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Browser', submenu: [
      key('Ctrl+T', actions.new), key('Ctrl+W', () => actions.close()),
      key('Ctrl+L', focusBar), key('Ctrl+D', actions.bookmark),
      key('Ctrl+R', () => wc().reload()), key('F5', () => wc().reload()),
      key('Alt+Left', actions.back), key('Alt+Right', actions.forward)
    ] },
    { role: 'editMenu' }
  ]));
  win = new BaseWindow({ width: 1200, height: 800, minWidth: 600, minHeight: 400, autoHideMenuBar: true });
  win.setMenuBarVisibility(false);
  ui = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.contentView.addChildView(ui);
  ipcMain.on('act', (e, name, arg) => {
    if (e.sender === ui.webContents && Object.hasOwn(actions, name)) actions[name](arg);
  });
  ui.webContents.loadFile('ui.html').then(() => newTab());
  win.on('resize', layout);
  win.on('closed', () => app.quit());
  layout();
});
