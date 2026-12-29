module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind', reanimated: false, unstable_transformImportMeta: true }],
      'nativewind/babel',
    ],
  };
};
