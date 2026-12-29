import { submitAndWait } from "./ready-bell.js";

const API = "https://demo.ready-bell.com/api1";

export function hello(uuid, name) {
  return submitAndWait({
    uuid,
    submit: signal => submit(signal, uuid, name),
    check: signal => check(signal, uuid),
    isFinished: json => Boolean(json.finished),
    checkInterval: 15000,
    timeout: 60000,
    requestTimeout: 10000,
    errorTimeout: 20000,
  });
}

// PUT is idempotent: repeating it with the same uuid does not start a second job.
async function submit(signal, uuid, name) {
  const res = await fetch(`${API}/${uuid}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
    signal,
  });
  if (!res.ok) throw new Error(`PUT failed: HTTP ${res.status}`);
  return res.json();
}

async function check(signal, uuid) {
  const res = await fetch(`${API}/${uuid}`, { signal });
  if (!res.ok) throw new Error(`GET failed: HTTP ${res.status}`);
  return res.json();
}
