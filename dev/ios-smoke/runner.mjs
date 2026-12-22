// Temporary: takes screenshots and moves the app in and out of the background when smoke.js asks.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, appendFileSync } from "node:fs";
import { createServer } from "node:http";

mkdirSync("shots", { recursive: true });
const simctl = (...args) => execFileSync("xcrun", ["simctl", ...args], { stdio: "inherit" });
const log = (text) => { console.log(text); appendFileSync("shots/log.txt", text + "\n"); };
const demo = spawn("npm", ["run", "demo"], { stdio: ["ignore", "inherit", "inherit"], detached: true });
const stop = () => { try { process.kill(-demo.pid); } catch {} };
const finish = (code) => { stop(); process.exit(code); };
setTimeout(() => { log("FAIL ran out of time"); try { simctl("io", "booted", "screenshot", "shots/timeout.png"); } catch {} finish(0); }, 6 * 60_000);

const site = async () => { try { return (await fetch("http://localhost:8787/api/library")).ok; } catch { return false; } };
while (!(await site())) await new Promise((r) => setTimeout(r, 1000));
log("website ready");

createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    response.setHeader("Access-Control-Allow-Origin", "*").end("ok");
    const value = body ? JSON.parse(body) : "";
    const kind = request.url.slice(1);
    if (kind === "log") log(value);
    if (kind === "shot") simctl("io", "booted", "screenshot", `shots/${value}.png`);
    if (kind === "background") {
      simctl("launch", "booted", "com.apple.Preferences");
      setTimeout(() => simctl("launch", "booted", "app.sone"), 18_000);
    }
    if (kind === "restart") {
      simctl("terminate", "booted", "app.sone");
      setTimeout(() => simctl("launch", "booted", "app.sone"), 1500);
    }
    if (kind === "offline") stop();
    if (kind === "done") { log("finished"); finish(0); }
  });
}).listen(8791, () => simctl("launch", "booted", "app.sone"));
