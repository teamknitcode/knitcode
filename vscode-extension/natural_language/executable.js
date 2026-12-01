'use strict';
const fs = require('node:fs');
const path = require('node:path');

function findExecutable(name, extraDirectories = []) {
  const filename = process.platform === 'win32' ? name + '.exe' : name;
  for (const directory of [...(process.env.PATH || '').split(path.delimiter), ...extraDirectories]) {
    if (!directory || !path.isAbsolute(directory)) continue;
    const file = path.join(directory, filename);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch { /* Try the next installation. */ }
  }
}
module.exports = {findExecutable};
