'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pptAnno', {
  isDesktop: true,
  platform: process.platform,
  setPointerMode: (mode) => ipcRenderer.invoke('overlay:pointer-mode', mode),
  setInteractiveRects: (rects) => ipcRenderer.invoke('overlay:interactive-rects', rects),
  onTogglePointer: (callback) => {
    ipcRenderer.on('overlay:toggle-pointer', () => callback());
  },
  saveInk: (data) => ipcRenderer.invoke('ink:save', data),
  loadInk: () => ipcRenderer.invoke('ink:load'),
  sendSyncCommand: (action) => ipcRenderer.invoke('sync:command', action),
  grabScreen: () => ipcRenderer.invoke('screen:grab'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  closeSettingsWindow: () => ipcRenderer.invoke('settings:close'),
  onSettingsChanged: (callback) => {
    ipcRenderer.on('settings:changed', (_event, settings) => callback(settings));
  },
  onInitialLanguage: (callback) => {
    ipcRenderer.on('settings:initial-language', (_event, language) => callback(language));
  },
  onEntering: (callback) => {
    ipcRenderer.on('sync:entering', () => callback());
  },
  onLeaving: (callback) => {
    ipcRenderer.on('sync:leaving', () => callback());
  },
  onSlidePosition: (callback) => {
    ipcRenderer.on('sync:position', (_event, position, total) => callback(position, total));
  },
  onSessionReset: (callback) => {
    ipcRenderer.on('sync:session-reset', () => callback());
  },
  onNotice: (callback) => {
    ipcRenderer.on('overlay:notice', (_event, message) => callback(message));
  },
  onTouchCapable: (callback) => {
    ipcRenderer.on('overlay:touch-capable', (_event, capable) => callback(capable));
  },
});
