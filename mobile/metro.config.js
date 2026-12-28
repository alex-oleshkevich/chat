const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const root = path.resolve(__dirname, '..');

// The rules of a chat, its types and the translations are shared with the website.
config.watchFolders = [path.join(root, 'resources/js'), path.join(root, 'lang')];
config.resolver.nodeModulesPaths = [path.join(__dirname, 'node_modules')];

module.exports = config;
