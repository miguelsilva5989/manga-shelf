const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// Make the shared catalog visible without serving the server's data directory.
config.watchFolders = [path.resolve(__dirname, "../../packages/core")];
module.exports = config;
