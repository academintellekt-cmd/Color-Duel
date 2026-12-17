const fs = require('node:fs');
const path = require('node:path');

class ResultOutbox {
  constructor(directory, send) {
    this.directory = directory;
    this.send = send;
  }

  file(id) {
    return path.join(this.directory, Buffer.from(id).toString('base64url') + '.json');
  }

  enqueue(message) {
    fs.mkdirSync(this.directory, { recursive: true });
    const file = this.file(message.session_id);
    const temporary = file + '.tmp';
    const fd = fs.openSync(temporary, 'w');
    try {
      fs.writeFileSync(fd, JSON.stringify(message));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, file);
  }

  acknowledge(id) {
    if (typeof id !== 'string' || !id) return;
    fs.rmSync(this.file(id), { force: true });
  }

  flush() {
    if (!fs.existsSync(this.directory)) return;
    for (const file of fs.readdirSync(this.directory)) {
      if (!file.endsWith('.json')) continue;
      const message = JSON.parse(fs.readFileSync(path.join(this.directory, file), 'utf8'));
      if (!this.send(message)) break;
    }
  }
}

module.exports = { ResultOutbox };
