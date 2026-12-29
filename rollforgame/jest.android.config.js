// The same tests as `npm test`, but with the app running as on Android:
//   npx jest -c jest.android.config.js
const { jest } = require('./package.json');

module.exports = {
  ...jest,
  preset: 'jest-expo/android',
  // appIcon.test.tsx covers a switch that only exists on iPhone.
  testPathIgnorePatterns: [...jest.testPathIgnorePatterns, 'appIcon.test.tsx'],
};
