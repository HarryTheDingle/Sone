// Temporary: takes screenshots, stands in for Cloudflare's sign-in, and moves the app in and out of the background when smoke.js asks.
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request as ask } from "node:http";

mkdirSync("shots", { recursive: true });
const PHONE = process.env.SMOKE_PHONE ?? "ios";
const run = (...command) => { try { execFileSync(command[0], command.slice(1), { stdio: ["ignore", "ignore", "inherit"] }); } catch (error) { log("note " + error.message.split("\n")[0]); } };
const phone = PHONE === "ios"
  ? {
      open: () => run("xcrun", "simctl", "launch", "booted", "app.sone"),
      leave: () => run("xcrun", "simctl", "launch", "booted", "com.apple.Preferences"),
      close: () => run("xcrun", "simctl", "terminate", "booted", "app.sone"),
      shot: (name) => run("xcrun", "simctl", "io", "booted", "screenshot", `shots/${name}.png`),
    }
  : {
      open: () => run("adb", "shell", "am", "start", "-n", "app.sone/.MainActivity"),
      leave: () => run("adb", "shell", "input", "keyevent", "KEYCODE_HOME"),
      close: () => run("adb", "shell", "am", "force-stop", "app.sone"),
      shot: (name) => run("sh", "-c", `adb exec-out screencap -p > shots/${name}.png`),
    };
const log = (text) => { console.log(text); appendFileSync("shots/log.txt", text + "\n"); };

// The demo website, moved to another port and with a real audiobook file in it.
writeFileSync("dev/demo-smoke.mjs", readFileSync("dev/demo.mjs", "utf8")
  .replaceAll("8787", "8777")
  .replace("rate * 12;", PHONE === "ios" ? "rate * 12;" : "rate * 60;")
  .replace("const body = tone(id * 3 + Number(file));", `const body = id === "7" ? (await import("node:fs")).readFileSync("dev/ios-smoke/files/a.m4b") : tone(id * 3 + Number(file));`)
  .replace("createServer((request, response) => {", "createServer(async (request, response) => {"));

const demo = spawn("node", ["dev/demo-smoke.mjs"], { stdio: ["ignore", "inherit", "inherit"], detached: true });
let isOff = false;
let isGuarded = false;
const stop = () => { isOff = true; try { process.kill(-demo.pid); } catch {} };
const finish = () => { stop(); process.exit(0); };
setTimeout(() => { log("FAIL ran out of time"); phone.shot("timeout"); finish(); }, (PHONE === "ios" ? 7 : 12) * 60_000);

// Stands where Cloudflare Access does: without the token, pages go to a sign-in page and calls are refused.
createServer((incoming, response) => {
  if (isOff) return incoming.socket.destroy();
  if (incoming.url.startsWith("/cdn-cgi/access/authorized")) {
    return response.writeHead(302, { "Set-Cookie": "CF_Authorization=smoke-token; Path=/; HttpOnly; SameSite=Lax", Location: "/api/profile" }).end();
  }
  const isIn = incoming.headers["cf-access-token"] === "smoke-token" || /CF_Authorization=smoke-token/.test(incoming.headers.cookie ?? "");
  if (isGuarded && !isIn) {
    if (!incoming.headers.accept?.includes("text/html")) return response.writeHead(401).end();
    return response.writeHead(302, { Location: `http://127.0.0.1:8791/login` }).end();
  }
  const headers = { ...incoming.headers, host: "localhost:8777" };
  if (headers.origin === "http://localhost:8787") headers.origin = "http://localhost:8777";
  const out = ask({ host: "127.0.0.1", port: 8777, path: incoming.url, method: incoming.method, headers }, (answer) => {
    response.writeHead(answer.statusCode, answer.headers);
    answer.pipe(response);
  });
  out.on("error", () => response.destroy());
  incoming.pipe(out);
}).listen(8787, "0.0.0.0");

const site = async () => { try { return (await fetch("http://127.0.0.1:8787/api/library")).ok; } catch { return false; } };
while (!(await site())) await new Promise((r) => setTimeout(r, 1000));
log("website ready");

createServer((request, response) => {
  if (request.url === "/login") {
    setTimeout(() => phone.shot("sign-in"), 2500);
    return response.setHeader("Content-Type", "text/html").end(`<meta name="viewport" content="width=device-width"><h1>Stand-in sign-in page</h1><script>setTimeout(() => (location.href = "http://localhost:8787/cdn-cgi/access/authorized"), 6000)</script>`);
  }
  if (request.url.startsWith("/media/")) {
    const body = readFileSync(`dev/ios-smoke/files/${request.url.slice(7)}`);
    const [, from, to] = request.headers.range?.match(/bytes=(\d+)-(\d*)/) ?? [];
    const start = Number(from ?? 0);
    const end = to ? Math.min(Number(to), body.length - 1) : body.length - 1;
    // TorBox doesn't always say what a file is, so neither does this.
    response.writeHead(from ? 206 : 200, { "Content-Type": "application/octet-stream", "Accept-Ranges": "bytes", "Content-Length": end - start + 1, ...(from && { "Content-Range": `bytes ${start}-${end}/${body.length}` }) });
    return response.end(body.subarray(start, end + 1));
  }
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    response.setHeader("Access-Control-Allow-Origin", "*").end("ok");
    if (request.method !== "POST") return;
    const value = body ? JSON.parse(body) : "";
    const kind = request.url.slice(1);
    if (kind === "log") log(value);
    if (kind === "shot") phone.shot(value);
    if (kind === "background") {
      phone.leave();
      if (PHONE !== "ios") {
        const shell = (...words) => run("adb", "shell", ...words);
        setTimeout(() => shell("cmd", "statusbar", "expand-notifications"), 3000);
        setTimeout(() => { phone.shot("notification"); shell("cmd", "statusbar", "collapse"); shell("input", "keyevent", "KEYCODE_SLEEP"); }, 6000);
        setTimeout(() => shell("input", "keyevent", "KEYCODE_WAKEUP"), 9000);
        setTimeout(() => { phone.shot("lock"); shell("wm", "dismiss-keyguard"); }, 11_500);
      }
      setTimeout(phone.open, 18_000);
    }
    if (kind === "restart") {
      phone.close();
      setTimeout(phone.open, 1500);
    }
    if (kind === "back") run("adb", "shell", "input", "keyevent", "KEYCODE_BACK");
    if (kind === "guard") isGuarded = true;
    if (kind === "offline") stop();
    if (kind === "done") { log("finished"); finish(); }
  });
}).listen(8791, "0.0.0.0", phone.open);
