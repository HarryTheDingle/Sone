// Temporary: drives the app in the simulator and reports to runner.mjs.
(() => {
  // The Android emulator draws without a graphics chip, so everything takes longer there.
  const slow = /Android/.test(navigator.userAgent) ? 3 : 1;
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const wait = (ms) => pause(ms * slow);
  const report = async (kind, data) => {
    try { await fetch("http://localhost:8791/" + kind, { method: "POST", mode: "no-cors", body: JSON.stringify(data) }); } catch (e) { document.title = String(e); }
  };
  const errors = [];
  addEventListener("error", (e) => report("log", "ERROR " + e.message));
  addEventListener("unhandledrejection", (e) => report("log", "REJECTED " + (e.reason?.message || e.reason)));
  const visible = (el) => !el.closest("[inert], [hidden]") && el.getClientRects().length > 0;
  const find = (label) => [...document.querySelectorAll("button")].filter(visible).find((b) => (b.getAttribute("aria-label") || b.textContent).trim().startsWith(label));
  const until = async (what, test, ms = 15000) => {
    for (const end = Date.now() + ms * slow; Date.now() < end; ) { const v = await test(); if (v) return v; await pause(200); }
    throw new Error("Timed out: " + what);
  };
  const press = async (label) => { const b = await until("button " + label, () => find(label)); b.click(); await wait(700); };
  const shot = async (name) => { await report("shot", name); await wait(2500); };
  const Sone = () => window.__sone ?? window.Capacitor.Plugins.Sone;
  const state = () => Sone().state();
  const check = (what, ok) => report("log", (ok ? "ok   " : "FAIL ") + what);
  const phase = localStorage.getItem("smoke") || "1";

  async function first() {
    await until("home", () => document.querySelector(".shortcuts"));
    await check("info " + JSON.stringify(await Sone().info()), true);
    await wait(3000);
    await check("covers shown " + document.querySelectorAll(".cover img").length, document.querySelectorAll(".cover img").length > 0);
    await shot("home");
    await press("Albums");
    await press([...document.querySelectorAll(".tile")].filter(visible).find((t) => t.textContent.includes("Winter Kitchen")).textContent.slice(0, 14));
    await wait(1500); await shot("album");
    await press("Play");
    const s = await until("playing", async () => { const s = await state(); return s.playing && !s.loading && s.time > 1 && s; });
    await check("plays, duration " + s.duration, s.duration > 10);
    await press("Open the player"); await wait(600); await shot("player");
    const { key, duration } = await state();
    await Sone().seek({ time: duration - 4 }); await pause(500);
    const sought = await state();
    await check("seeks " + sought.time, sought.time >= duration - 4 || sought.key > key);
    await until("next song by itself", async () => (await state()).key === key + 1 && (await state()).time > 0.5, 12000);
    await wait(500);
    await check("moved on, page shows " + document.querySelector(".full-names strong").textContent, document.querySelector(".full-names strong").textContent === "Frost on the Glass");
    await press("Queue"); await shot("queue"); await press("Queue");
    await Sone().setRate({ rate: 1.5 }); await wait(800); await check("rate", (await state()).rate === 1.5); await Sone().setRate({ rate: 1 });
    if ((await Sone().info()).platform === "android") {
      await report("back", 1);
      await until("back closes the player", () => document.querySelector(".full").inert); await check("back closes the player", true);
      await wait(600); await report("back", 1); await wait(900);
      await check("back leaves the album", !find("Save to this phone") && !find("Saved to this phone")); await press("Winter Kitchen");
    } else await press("Close the player");
    await press("Save to this phone");
    await until("saved", () => find("Saved to this phone"), 20000);
    await check("saved files " + JSON.stringify((await Sone().downloads()).files).slice(0, 300), true);
    await Sone().pause();
    await press("Back"); await press("Audiobooks"); await press("The Salt Road"); await press("Play");
    await until("book playing", async () => (await state()).time > 4);
    await Sone().pause(); await wait(900);
    await check("place kept " + JSON.stringify((await state()).places), Object.keys((await state()).places).length === 1);
    const me = await Sone().request({ method: "GET", path: "/api/me" });
    await check("place reached the website " + JSON.stringify(JSON.parse(me.body).bookProgress), Object.keys(JSON.parse(me.body).bookProgress).length === 1);
    await shot("book");
    await press("Back"); await press("Search"); await shot("search");
    await press("Audiobooks"); [...document.querySelectorAll(".tile")].filter(visible).find((t) => !t.textContent.includes("Salt Road")).click(); await until("chapters", () => document.body.textContent.includes("February")); await wait(600); await shot("chapters");
    for (const name of ["a.mp3", "a.flac", "a.m4a", "a.m4b", "alac.m4a", "a.ogg", "a.opus"]) {
      const format = name.split(".").pop();
      await Sone().setQueue({ index: 0, time: 0, duration: 0, play: true, items: [{ key: 900, trackId: "none", albumId: "none", title: name, artist: "", album: "", isBook: false, path: "http://localhost:8791/media/" + name, format, art: [] }] });
      const heard = await until("sound", async () => { const s = await state(); return (s.error || (s.time > 0.7 && s.playing)) && s; }, 9000).catch(() => null);
      await check(`${name} ${heard ? heard.error || "plays, " + heard.duration : "never started"}`, heard && !heard.error);
    }
    await press("Home"); await press("Winter Kitchen"); await press("Shuffle");
    await until("playing for background", async () => (await state()).time > 1);
    await Sone().seek({ time: (await state()).duration - 8 }); await pause(700);
    localStorage.setItem("smoke", "2");
    localStorage.setItem("before", JSON.stringify(await state()));
    await report("background", 1);
  }

  async function back() {
    // Runs when the app is opened again after playing in the background.
    const before = JSON.parse(localStorage.getItem("before"));
    await wait(1500);
    const now = await state();
    await check(`carried on in the background: song ${before.key} at ${before.time.toFixed(1)}s, now ${now.key} at ${now.time.toFixed(1)}s, playing ${now.playing}`, now.key > before.key);
    await check("page caught up: " + document.querySelector(".mini strong")?.textContent, true);
    localStorage.setItem("smoke", "3");
    localStorage.setItem("before", JSON.stringify(now));
    await Sone().pause();
    await report("restart", 1);
  }

  async function reopened() {
    await until("home", () => document.querySelector(".mini"));
    await wait(1000);
    const now = await state();
    await check(`queue is back after closing the app: key ${now.key} at ${now.time.toFixed(1)} of ${now.duration}, playing ${now.playing}`, now.key > 0 && !now.playing);
    await report("guard", 1); await wait(500);
    await press("Library"); await press("Refresh your library");
    await until("told to sign in again", () => find("Sign in")); await shot("expired");
    await press("Sign in");
    await until("signed in", () => !find("Sign in"), 25000);
    await wait(1500);
    const answer = await Sone().request({ method: "GET", path: "/api/library" });
    await check("signed in, and the website answers " + answer.status, answer.status === 200);
    await shot("signed-in");
    await report("log", "Now with the website switched off");
    await report("offline", 1); await wait(1500);
    await press("Library"); await press("On this phone"); await shot("saved");
    await press("Play");
    await until("plays without the website", async () => { const s = await state(); return s.playing && s.time > 1; });
    await check("plays saved songs offline", true);
    await shot("offline");
    await report("done", 1);
  }

  const run = (part) => part().catch(async (e) => { await report("log", "FAIL " + e.message); await report("shot", "stopped"); await wait(2500); await report("done", 1); });
  if (phase === "1") {
    localStorage.setItem("smoke", "1");
    run(first);
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && localStorage.getItem("smoke") === "2" && run(back));
  } else if (phase === "2") run(back);
  else run(reopened);
})();
