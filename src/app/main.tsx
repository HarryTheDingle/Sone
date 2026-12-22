import { createRoot } from "react-dom/client";
import { App } from "./App";
import { native } from "./native";
import { connect } from "./website";
import "./app.css";

async function start() {
  const [info, accent, recent] = await Promise.all([native.info(), native.read({ key: "accent" }), native.read({ key: "recent" }), connect()]);
  createRoot(document.getElementById("root")!).render(
    <App isSignedIn={info.signedIn} accent={accent.value} recent={recent.value ? (JSON.parse(recent.value) as string[]) : []} />,
  );
}

void start();
