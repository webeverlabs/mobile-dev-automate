const {
  withDangerousMod,
  createRunOncePlugin
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dest, name);
    if (fs.statSync(s).isDirectory()) copyRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

const withWwwAssets = (config) => {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const projectRoot = cfg.modRequest.projectRoot;
      const platformRoot = cfg.modRequest.platformProjectRoot;
      const src = path.join(projectRoot, 'assets', 'www');
      const dest = path.join(platformRoot, 'app', 'src', 'main', 'assets', 'www');
      if (fs.existsSync(src)) {
        copyRecursive(src, dest);
      }
      return cfg;
    }
  ]);
};

module.exports = createRunOncePlugin(withWwwAssets, 'with-dolphine-www', '1.0.0');
