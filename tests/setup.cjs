const path = require('path');
require('@babel/register')({
  configFile: path.join(__dirname, '..', 'src', '.babelrc'),
  babelrc: false,
  ignore: [/node_modules/],
  extensions: ['.js'],
});