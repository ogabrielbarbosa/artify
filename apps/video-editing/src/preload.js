'use strict'

const { contextBridge, ipcRenderer } = require('electron')

const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a)

contextBridge.exposeInMainWorld('artify', {
  // conta e Meus conteúdos
  accountCurrent: call('account:current'),
  login: (email, password) => ipcRenderer.invoke('account:login', { email, password }),
  logout: call('account:logout'),
  contentBoard: call('content:board'),
  contentCard: call('content:card'),
  openWeb: call('web:open'),
  // editor de vídeo
  listStudios: call('studios:list'),
  listDrafts: call('drafts:list'),
  newProject: call('project:new'),
  saveProject: call('project:save'),
  askCloseDraft: call('draft:close'),
  deleteDraft: call('draft:delete'),
  listRecents: call('recents:list'),
  removeRecent: call('recents:remove'),
  chooseProject: call('project:choose'),
  openProject: call('project:open'),
  stopStudio: call('studio:stop'),
  rememberStudio: call('studio:remember'),
  showInFinder: call('finder:show'),
  focus: call('app:focus'),
  // voz
  voiceStatus: call('voice:status'),
  voiceStart: call('voice:start'),
  voiceVoices: call('voice:voices'),
  voiceGenerate: call('voice:generate'),
  voiceHistory: call('voice:history'),
  voiceHistoryAudio: call('voice:history:audio'),
  voiceHistoryDelete: call('voice:history:delete'),
  voiceHistoryExport: call('voice:history:export'),
  voiceInsert: call('voice:insert'),
  voiceClone: call('voice:clone'),
  voiceDesignSave: call('voice:design:save'),
  voiceProfileDelete: call('voice:profile:delete'),
  voiceProfileAudio: call('voice:profile:audio'),
  voicePreview: call('voice:preview'),
  voiceVoxcpmInstall: call('voice:voxcpm:install'),
  voiceModels: call('voice:models'),
  micAsk: call('mic:ask'),
  // Canva
  canvaList: call('canva:list'),
  canvaGet: call('canva:get'),
  canvaCreate: call('canva:create'),
  canvaOps: call('canva:ops'),
  canvaStyles: call('canva:styles'),
  canvaStyleSave: call('canva:style:save'),
  canvaStyleDelete: call('canva:style:delete'),
  canvaNewCard: call('canva:new-card'),
  canvaPhotos: call('canva:photos'),
  canvaPhotoUpload: call('canva:photo:upload'),
  canvaCutout: call('canva:cutout'),
  canvaBrand: call('canva:brand'),
  canvaExport: call('canva:export'),
  canvaWatch: call('canva:watch'),
  onCanvaActivity: (fn) => {
    const h = (_e, a) => fn(a)
    ipcRenderer.on('canva:activity', h)
    return () => ipcRenderer.removeListener('canva:activity', h)
  },
  // janela escondida que desenha as páginas para exportar
  renderJob: call('render:job'),
  renderReady: (i, error) => ipcRenderer.send('render:ready', i, error || null),
  onRenderPage: (fn) => ipcRenderer.on('render:page', (_e, i) => fn(i)),
  onMenu: (fn) => ipcRenderer.on('menu', (_e, action) => fn(action)),
})
