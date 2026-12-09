const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const stage = path.join(root, ".sam-src");
if (fs.existsSync(stage) && fs.lstatSync(stage).isSymbolicLink()) throw new Error("A pasta de build deve ser local.");
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(path.join(stage, "db"), { recursive: true });
for (const arquivo of ["package.json", "package-lock.json", "db/prod-ca-2021.crt"]) {
  fs.copyFileSync(path.join(root, arquivo), path.join(stage, arquivo));
}
fs.writeFileSync(path.join(stage, ".npmrc"), "omit=dev\n");
