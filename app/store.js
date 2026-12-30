const fs = require("node:fs");
function read(file, fallback, valid) {
  for (const source of [file, file + ".bak"]) {
    if (!fs.existsSync(source)) continue;
    try {
      const value = JSON.parse(fs.readFileSync(source, "utf8"));
      if (valid(value)) return value;
    } catch {}
    if (source === file) fs.renameSync(file, file + ".invalid-" + Date.now());
  }
  return fallback;
}
function write(file, data) {
  fs.writeFileSync(file + ".tmp", JSON.stringify(data, null, 2));
  if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak");
  fs.renameSync(file + ".tmp", file);
  if (!fs.existsSync(file + ".bak")) fs.copyFileSync(file, file + ".bak");
}
module.exports = { read, write };
