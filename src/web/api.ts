interface Transport {
  send(url: string, init?: RequestInit): Promise<Response>;
  /** What to try when something fails and the server didn't say why. */
  advice: string;
}

let transport: Transport = {
  send: (url, init) => fetch(url, init),
  advice: "Check your connection, or reload the page to sign in again.",
};

/** Calls our own server. The phone app sends these itself, because its pages aren't on the website. */
export const api = (url: string, init?: RequestInit) => transport.send(url, init);
export const advice = () => transport.advice;

export function setTransport(next: Transport) {
  transport = next;
}
