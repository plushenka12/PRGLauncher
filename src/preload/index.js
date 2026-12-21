const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('launcher', {
  // Steam
  getSteamProfileLibrary: (profile, token) => ipcRenderer.invoke('steam:profileLibrary', { profile, token }),
  searchRawg: (query, pageSize, token) => ipcRenderer.invoke('rawg:search', { query, pageSize, token }),
  launchGame:      (appId) => ipcRenderer.invoke('steam:launchGame', appId),
  installStatus:   (appId) => ipcRenderer.invoke('steam:installStatus', appId),
  requestInstall:  (appId) => ipcRenderer.invoke('steam:requestInstall', appId),
  hideSteamWindow: () => ipcRenderer.invoke('steam:hideWindow'),
  trackSteamApps:  (appIds) => ipcRenderer.invoke('steam:trackApps', appIds),
  onSteamStatus:  (callback) => ipcRenderer.on('steam:status', (_, status) => callback(status)),
  getSteamCollection: (name) => ipcRenderer.invoke('steam:getCollection', name),
  getSteamStoreGames: (appIds) => ipcRenderer.invoke('steam:getStoreGames', appIds),
  onSteamCollection: (callback) => ipcRenderer.on('steam:collection', (_, collection) => callback(collection)),
  getRunningAppId: ()      => ipcRenderer.invoke('steam:getRunningAppId'),
  onSteamRunningApp: (callback) => ipcRenderer.on('steam:runningApp', (_, status) => callback(status)),

  // Local executables
  chooseExecutable: () => ipcRenderer.invoke('local:chooseExecutable'),
  launchLocalGame: (payload) => ipcRenderer.invoke('local:launchGame', payload),
  launchCompanion: (payload) => ipcRenderer.invoke('local:launchCompanion', payload),
  closeCompanions: (gameId) => ipcRenderer.invoke('local:closeCompanions', gameId),

  // HowLongToBeat (keyless, on-demand metadata lookup)
  searchHltb: (query) => ipcRenderer.invoke('hltb:search', query),
  fetchHltbGame: (url) => ipcRenderer.invoke('hltb:fetchGame', url),
  openHltbGame: (url) => ipcRenderer.invoke('hltb:openGame', url),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  openReviewLink: (url) => ipcRenderer.invoke('review:openLink', url),

  // Backloggd public-profile importer (no password or private data)
  importBackloggdProfile: (url) => ipcRenderer.invoke('backloggd:importProfile', url),

  // Nintendo (experimental connector)
  setNintendoProfile: (uid) => ipcRenderer.invoke('nintendo:setProfile', uid),
  getSteamImportGames: () => ipcRenderer.invoke('steam:importGames'),
  openNintendoAuth:  () => ipcRenderer.invoke('nintendo:openAuth'),
  nintendoAuthStatus: () => ipcRenderer.invoke('nintendo:authStatus'),
  disconnectNintendo: () => ipcRenderer.invoke('nintendo:disconnect'),
  completeNintendoAuth: (callbackUrl) => ipcRenderer.invoke('nintendo:completeAuth', callbackUrl),
  fetchNintendoHistory: () => ipcRenderer.invoke('nintendo:fetchHistory'),
  onNintendoAuthComplete: (callback) => ipcRenderer.on('nintendo:authComplete', (_, status) => callback(status)),

  // Window controls
  minimize:    () => ipcRenderer.invoke('app:minimize'),
  hide:        () => ipcRenderer.invoke('app:hide'),
  maximize:    () => ipcRenderer.invoke('app:maximize'),
  isMaximized: () => ipcRenderer.invoke('app:isMaximized'),
  exportBackup: (payload) => ipcRenderer.invoke('app:exportBackup', payload),
  exportDiagnostics: (payload) => ipcRenderer.invoke('app:exportDiagnostics', payload),
  importBackup: () => ipcRenderer.invoke('app:importBackup'),
  checkForUpdates: () => ipcRenderer.invoke('app:checkForUpdates'),
  downloadUpdate: () => ipcRenderer.invoke('app:downloadUpdate'),
  installUpdate: () => ipcRenderer.invoke('app:installUpdate'),
  onUpdateStatus: (callback) => ipcRenderer.on('app:updateStatus', (_, status) => callback(status)),

  // Floating mini bar
  showMiniBar:  (state) => ipcRenderer.invoke('mini:show', state),
  updateMiniBar:(state) => ipcRenderer.invoke('mini:update', state),
  restoreMain:  () => ipcRenderer.invoke('mini:restore'),
  launchFromMini: (gameId) => ipcRenderer.invoke('mini:launch', gameId),
  hideMiniBar:  () => ipcRenderer.invoke('mini:hide'),
  setMiniBarHidden: (hidden) => ipcRenderer.invoke('mini:setHidden', hidden),
  isMiniBarHidden: () => ipcRenderer.invoke('mini:isHidden'),
  onMiniBarHidden: (callback) => ipcRenderer.on('mini:hidden', (_, hidden) => callback(Boolean(hidden))),

  // Switch on the monitor's HDMI input: one button flips the monitor between
  // the PC and the console, both ways.
  openSwitchView: () => ipcRenderer.invoke('switch:open'),
  listMonitors: () => ipcRenderer.invoke('monitor:list'),
  saveMonitorConfig: (config) => ipcRenderer.invoke('monitor:saveConfig', config),
  switchMonitor: (toConsole) => ipcRenderer.invoke('monitor:switch', toConsole),
  getMonitorState: () => ipcRenderer.invoke('monitor:getState'),
  onMonitorState: (callback) => ipcRenderer.on('monitor:state', (_, state) => callback(state)),
  onOpenSwitchSettings: (callback) => ipcRenderer.on('app:openSwitchSettings', () => callback()),
  getN3dsStatus: () => ipcRenderer.invoke('n3ds:getStatus'),
  setN3dsEnabled: (enabled) => ipcRenderer.invoke('n3ds:setEnabled', enabled),
  newN3dsCode: () => ipcRenderer.invoke('n3ds:newCode'),
  takeN3dsPending: () => ipcRenderer.invoke('n3ds:takePending'),
  onN3dsUploaded: (callback) => ipcRenderer.on('n3ds:uploaded', () => callback()),
  onMiniLaunch: (callback) => ipcRenderer.on('mini:launch', (_, gameId) => callback(gameId)),
  pauseMiniSession: () => ipcRenderer.send('mini:pause'),
  onMiniState:  (callback) => ipcRenderer.on('mini:state', (_, state) => callback(state)),
  onMiniPause:  (callback) => ipcRenderer.on('mini:pause', callback),
  getSteamArt: (appIds) => ipcRenderer.invoke('art:steam', appIds),
  getCoverThumbs: () => ipcRenderer.invoke('covers:index'),
  requestCoverThumbs: (urls) => ipcRenderer.invoke('covers:request', urls),
  setCouchFullscreen: (on) => ipcRenderer.invoke('couch:setFullscreen', on),
  updateJumpList: (payload) => ipcRenderer.invoke('jumplist:update', payload),
  takeJumpLaunch: () => ipcRenderer.invoke('jumplist:takePending'),
  onJumpLaunch: (callback) => ipcRenderer.on('jumplist:launch', (_, gameId) => callback(gameId)),
  onSlept: (callback) => ipcRenderer.on('power:slept', (_, span) => callback(span)),
  onMiniQuiet:  (callback) => ipcRenderer.on('mini:quiet', (_, quiet) => callback(Boolean(quiet))),

  // Built-in browser (pages run in their own session without this bridge)
  browserGetState: () => ipcRenderer.invoke('browser:getState'),
  browserSetViewport: (payload) => ipcRenderer.invoke('browser:setViewport', payload),
  browserNewTab: (url) => ipcRenderer.invoke('browser:newTab', url),
  browserOpen: (payload) => ipcRenderer.invoke('browser:open', payload),
  browserNavigate: (id, text) => ipcRenderer.invoke('browser:navigate', id, String(text || '')),
  browserActivate: (id) => ipcRenderer.invoke('browser:activate', id),
  browserMove: (id, index) => ipcRenderer.invoke('browser:move', id, index),
  browserAction: (id, name) => ipcRenderer.invoke('browser:action', id, name),
  browserDetach: (id, point) => ipcRenderer.invoke('browser:detach', id, point),
  browserFocusWindow: (id) => ipcRenderer.invoke('browser:focusWindow', id),
  browserFind: (id, text, options) => ipcRenderer.invoke('browser:find', id, text, options),
  browserStopFind: (id) => ipcRenderer.invoke('browser:stopFind', id),
  browserTabMenu: (id) => ipcRenderer.invoke('browser:tabMenu', id),
  browserChoose: (items) => ipcRenderer.invoke('browser:choose', items),
  browserSetLanguage: (language) => ipcRenderer.invoke('browser:setLanguage', language),
  browserSetAdblock: (enabled) => ipcRenderer.invoke('browser:setAdblock', enabled),
  browserSetAdAllowed: (id, allowed) => ipcRenderer.invoke('browser:setAdAllowed', id, allowed),
  browserClearSiteData: () => ipcRenderer.invoke('browser:clearSiteData'),
  onBrowserState: (callback) => ipcRenderer.on('browser:state', (_, state) => callback(state)),
  onBrowserCommand: (callback) => ipcRenderer.on('browser:command', (_, command) => callback(command)),
  onBrowserShowPage: (callback) => ipcRenderer.on('browser:showPage', () => callback()),
  onBrowserFullscreen: (callback) => ipcRenderer.on('browser:fullscreen', (_, on) => callback(Boolean(on))),

  // Platform
  platform: process.platform,
  isElectron: true,
})
