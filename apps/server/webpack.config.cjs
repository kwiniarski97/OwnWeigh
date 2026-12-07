const nodeExternals = require('webpack-node-externals');

// Bundle @ow/shared (TS source with extensionless imports) into dist/main.js.
// Everything else stays external and is resolved from node_modules at runtime.
module.exports = (options) => ({
  ...options,
  entry: './src/main.ts',
  externals: [nodeExternals({ modulesDir: require('path').resolve(__dirname, '../../node_modules'), allowlist: [/^@ow\/shared/] })],
  module: {
    rules: [
      {
        test: /\.ts$/,
        exclude: /node_modules\/(?!@ow\/)/,
        use: { loader: 'ts-loader', options: { transpileOnly: true, configFile: 'tsconfig.build.json' } },
      },
    ],
  },
  resolve: { extensions: ['.ts', '.js', '.json'] },
  output: { ...options.output, filename: 'main.js' },
});
