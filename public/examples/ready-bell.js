// declareAsyncApi() turns an asynchronous REST API (submit a job, then check it until it is completed)
// into one async call. Between checks it waits for a Ready Bell notification, not just a timer.
import dgram from "node:dgram";

// One UDP socket for the whole process: all calls listen on it at once.
const socket = dgram.createSocket("udp4");
const bells = new Map(); // lowercase uuid -> ring()

socket.on("message", msg => {
  const [command, uuid] = msg.toString().trim().split(" ");
  if (command === "Ready") bells.get(uuid)?.();
});
// A failed send (e.g. ready-bell.com does not resolve) is only logged: the checks still run on their timers.
socket.on("error", err => console.log(`Ready Bell: ${err.message}`));
socket.unref(); // the socket alone does not keep the process running

// Listens for "Ready {uuid}" until close(). wait(ms) is sleep(ms) that ends early on "Ready {uuid}",
// also on one that came before wait() was called.
function listen(uuid, ms) {
  uuid = uuid.toLowerCase(); // Ready Bell answers with the uuid in lowercase
  let rang = false; // "Ready" came while nobody was waiting
  let wake = null;  // ends the current wait()
  // Listen again before each wait, so the subscription (and the NAT mapping) outlives it.
  const subscribe = ms => socket.send(`Listen ${uuid} ${Math.ceil(2 * ms / 1000)}`, 3137, "ready-bell.com");

  bells.set(uuid, () => {
    if (wake) wake();
    else rang = true;
  });
  subscribe(ms);
  return {
    wait: ms => new Promise(resolve => {
      if (rang) {
        rang = false;
        return resolve();
      }
      subscribe(ms);
      const timer = setTimeout(() => { wake = null; resolve(); }, ms);
      wake = () => { wake = null; clearTimeout(timer); resolve(); };
    }),
    close: () => bells.delete(uuid),
  };
}

// call() returns the json for which isCompleted() is true:
// - a failed submit() throws at once;
// - after a check() that is not completed, the next one comes in reCheck ms;
// - after a failed check(), the next one comes in errorRetry ms; once checks have kept failing for
//   errorTimeout ms, the last error is thrown;
// - if the job is not completed within timeout ms, an error with the last state in its message is thrown.
// A "Ready {uuid}" notification ends any of these waits early.
// submit(signal) and check(signal) get an AbortSignal that aborts after timeout ms: pass it to fetch(), so a
// request that hangs does not keep call() past the deadline.
export function declareAsyncApi({ uuid, submit, check, isCompleted, reCheck, timeout, errorRetry, errorTimeout }) {
  return {
    async call() {
      const deadline = Date.now() + timeout;
      const signal = AbortSignal.timeout(timeout);
      const bell = listen(uuid, reCheck);
      try {
        let json = await submit(signal);
        let failureStarted = null; // when check() began failing; null while it succeeds
        while (!isCompleted(json)) {
          const timeLeft = deadline - Date.now();
          if (timeLeft <= 0) throw new Error(`Not completed in ${timeout} ms: ${JSON.stringify(json)}`);
          const pause = failureStarted === null ? reCheck : errorRetry;
          await bell.wait(Math.min(pause, timeLeft)); // never past the deadline
          try {
            json = await check(signal);
            failureStarted = null;
          } catch (err) {
            failureStarted ??= Date.now();
            if (Date.now() - failureStarted >= errorTimeout) throw err;
            console.log(`${err.message}; retry in ${errorRetry} ms`);
          }
        }
        return json;
      } finally {
        bell.close();
      }
    },
  };
}
