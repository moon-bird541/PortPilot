const fs = require("node:fs");
const path = require("node:path");
const { stripVTControlCharacters } = require("node:util");
function logFile(root, port, id) {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("无效端口");
  const folder = path.join(root, "service-logs");
  fs.mkdirSync(folder, { recursive: true });
  return path.join(folder, `${id || port}.log`);
}
function append(file, type, text) {
  try {
    const lines = stripVTControlCharacters(text)
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .replace(/\n$/, "")
      .split("\n");
    const time = Date.now();
    const data = lines
      .slice(-500)
      .map((line) => JSON.stringify([time, type, line.slice(0, 8192)]) + "\n")
      .join("");
    if (
      (fs.statSync(file, { throwIfNoEntry: false })?.size || 0) +
        Buffer.byteLength(data) >
      1048576
    )
      fs.writeFileSync(file, "");
    fs.appendFileSync(file, data);
  } catch {
    /* 日志写入失败时继续消费输出，避免阻塞服务。 */
  }
}
function read(file, previous) {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  const version = stat ? `${stat.mtimeMs}:${stat.size}` : "empty";
  if (version === previous) return null;
  const rows = [];
  if (stat?.size) {
    const fd = fs.openSync(file, "r");
    try {
      const buf = Buffer.alloc(Math.min(stat.size, 128 * 1024));
      const n = fs.readSync(fd, buf, 0, buf.length, stat.size - buf.length);
      for (const line of buf.toString("utf8", 0, n).split("\n").slice(-501)) {
        if (!line) continue;
        try {
          rows.push(JSON.parse(line));
        } catch {
          /* 跳过截断的行。 */
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  }
  return { version, rows };
}
module.exports = { logFile, append, read };
