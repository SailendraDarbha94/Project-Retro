// The app reuses the games' bitmap font from the shared engine package, which lives outside this folder.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, '../../packages/engine/src')];
module.exports = config;
