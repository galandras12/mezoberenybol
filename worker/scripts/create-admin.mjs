#!/usr/bin/env node
// Első adminisztrátor létrehozása. A jelszót NEM parancssori argumentumban adjuk meg (nem kerül a shell-előzménybe).
//   PEPPER=<ugyanaz mint a Worker titka> ADMIN_PASSWORD='...' node scripts/create-admin.mjs <felhasználónév> "<Teljes név>"
// A kimenet egy SQL-parancs, amit a `wrangler d1 execute mezoberenybol --remote --command "<SQL>"` futtat.
import { createHmac, pbkdf2Sync, randomBytes, randomUUID } from "node:crypto";
const [username, name] = process.argv.slice(2), pepper = process.env.PEPPER, pw = process.env.ADMIN_PASSWORD, ITER = 100000;
const die = m => { console.error("Hiba: " + m); process.exit(1); };
if (!username || !name) die("használat: node scripts/create-admin.mjs <felhasználónév> \"<Teljes név>\"");
if (!/^[a-z0-9._-]{3,32}$/i.test(username)) die("a felhasználónév 3–32 karakter: betű, szám, . _ -");
if (!pepper || pepper.length < 32) die("PEPPER környezeti változó kell (min. 32 karakter)");
if (!pw || pw.length < 12) die("ADMIN_PASSWORD környezeti változó kell (min. 12 karakter)");
const q = s => "'" + s.replaceAll("'", "''") + "'";
const salt = randomBytes(16), pre = createHmac("sha256", pepper).update(pw, "utf8").digest();
const hash = pbkdf2Sync(pre, salt, ITER, 32, "sha256");
const b64u = b => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
console.log(`INSERT INTO users(id,username,name,role,pw_hash,pw_salt,pw_iter,must_change,created_at) VALUES(${q(randomUUID())},${q(username.toLowerCase())},${q(name)},'admin',${q(b64u(hash))},${q(b64u(salt))},${ITER},0,${Math.floor(Date.now() / 1000)});`);
