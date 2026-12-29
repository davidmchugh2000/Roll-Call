const crypto = require('crypto');
const fs = require('fs');
const { IOSConfig, withFinalizedMod } = require('expo/config-plugins');

/** Expo gives the privacy manifest random ids in the Xcode project each time; these come from its name instead. */
function stableIds(source) {
  return source.replace(
    /[0-9A-F]{24}( \/\* (PrivacyInfo\.xcprivacy(?: in Resources)?) \*\/)/g,
    (_match, comment, name) => crypto.createHash('sha256').update(name).digest('hex').slice(0, 24).toUpperCase() + comment
  );
}

/** iOS only: generating the project twice from the same commit gives the same files, so two copies can be compared. */
module.exports = function withStablePrivacyIds(config) {
  return withFinalizedMod(config, [
    'ios',
    (mod) => {
      const project = IOSConfig.Paths.getPBXProjectPath(mod.modRequest.projectRoot);
      fs.writeFileSync(project, stableIds(fs.readFileSync(project, 'utf8')));
      return mod;
    },
  ]);
};
module.exports.stableIds = stableIds;
