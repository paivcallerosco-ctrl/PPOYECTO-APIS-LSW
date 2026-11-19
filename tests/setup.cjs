const path = require('path');
require('@babel/register')({
  configFile: path.join(__dirname, '..', 'src', '.babelrc'),
  babelrc: false,
  ignore: [/node_modules/],
  extensions: ['.js'],
});

/*const path = require('node:path');

const babelRegister = require('@babel/register');

const register = babelRegister.default || babelRegister;

register({
    configFile: path.join(__dirname, '..', 'src', '.babelrc'),
    babelrc: false,
    ignore: [/node_modules/],
    extensions: ['.js']
});*/