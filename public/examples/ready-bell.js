import dgram from "node:dgram";

// One UDP socket for the whole process. Each pending submitAndWait() adds its own listener and removes it
// when it ends, so two calls with the same uuid run side by side.
const readyListeners = new Set();
const socket = openUdpSocket();

function openUdpSocket() {
  const socket = dgram.createSocket("udp4");
  socket.on("message", msg => {
    const [command, uuid] = msg.toString().trim().split(" ");
    if (command === "Ready") for (const listener of readyListeners) listener(uuid);
  });
  // A failed send (e.g. ready-bell.com does not resolve) is only logged: the checks still run on their timers.
  socket.on("error", err => console.log(`Ready Bell: ${err.message}`));
  socket.unref(); // the socket alone does not keep the process running
  return socket;
}

function sendToReadyBell(packet) {
  socket.send(packet, 3137, "ready-bell.com");
}

/**
 * Submits a job to an asynchronous REST API and waits until it is finished.
 *
 * Returns a promise that resolves with the JSON for which isFinished() returns true:
 * - a failed submit() rejects the promise immediately;
 * - check() runs every checkInterval ms and on each "Ready {uuid}" notification.
 *   Checks run one at a time: a check requested while another is running starts
 *   immediately after the current one finishes;
 * - if check() keeps failing for errorTimeout ms, the last error rejects the promise;
 * - after timeout ms, check() runs one last time, after which the promise is rejected
 *   if the job is still not finished.
 *
 * submit(signal) and check(signal) receive an AbortSignal that is aborted after
 * requestTimeout ms or when the promise settles, whichever comes first. Pass it to
 * fetch() so that a stalled request does not hold up the promise indefinitely.
 *
 * @param {object} options
 * @param {string} options.uuid - the job's UUID; a "Ready {uuid}" notification triggers a check immediately
 * @param {(signal: AbortSignal) => Promise<any>} options.submit - function that starts the job (may also return its state)
 * @param {(signal: AbortSignal) => Promise<any>} options.check - function that retrieves the job's current state
 * @param {(json: any) => boolean} options.isFinished - function that checks whether a state represents a finished job
 * @param {number} options.checkInterval - ms between checks when no notification arrives
 * @param {number} options.timeout - ms after which the final check runs
 * @param {number} options.requestTimeout - maximum duration of an individual submit() or check() call, in ms
 * @param {number} options.errorTimeout - maximum duration for which check() may keep failing before the promise is rejected, in ms
 * @returns {Promise<any>} the JSON state for which isFinished() returns true
 */
export async function submitAndWait({
  uuid, submit, check, isFinished, checkInterval, timeout, requestTimeout, errorTimeout,
}) {
  uuid = uuid.toLowerCase(); // Ready Bell answers with the uuid in lowercase
  const listen = `Listen ${uuid} ${Math.ceil(2 * checkInterval / 1000)}`; // outlives the pause between checks
  return new Promise((resolve, reject) => {
    const aborter = new AbortController();
    const signal = aborter.signal; // aborted once the promise is settled
    let failureStarted = null;
    let checking = false; // a check() is running
    let again = false;    // a check was asked for while one was running
    let timedOut = false; // the next check is the last one
    const onReady = readyUuid => {
      if (readyUuid === uuid) poll();
    };

    readyListeners.add(onReady);
    sendToReadyBell(listen);
    const timer = setTimeout(onTimeout, timeout);
    const interval = setInterval(poll, checkInterval);
    submit(requestSignal())
      .then(json => {
        if (isFinished(json)) complete(json);
      })
      .catch(fail);

    function requestSignal() {
      return AbortSignal.any([signal, AbortSignal.timeout(requestTimeout)]);
    }

    async function poll() {
      if (checking) {
        again = true;
        return;
      }
      checking = true;
      await checkOnce(timedOut);
      checking = false;
      if (signal.aborted) return;
      if (again || timedOut) {
        again = false;
        poll();
      }
    }

    async function checkOnce(isLast) {
      if (!isLast) sendToReadyBell(listen); // renew the subscription (and the NAT mapping) before each check
      try {
        const json = await check(requestSignal());
        failureStarted = null;
        if (isFinished(json)) complete(json);
        else if (isLast) fail(new Error(`Not finished in ${timeout} ms: ${JSON.stringify(json)}`));
      } catch (err) {
        if (signal.aborted) return;
        if (timedOut && !isLast) return; // only the last check decides now
        failureStarted ??= Date.now();
        if (isLast || Date.now() - failureStarted >= errorTimeout) fail(err);
        else console.log(`Check failed, will retry: ${err.message}`);
      }
    }

    function onTimeout() {
      timedOut = true;
      clearInterval(interval);
      readyListeners.delete(onReady);
      poll();
    }

    function complete(json) {
      stop();
      resolve(json);
    }

    function fail(err) {
      stop();
      reject(err);
    }

    function stop() {
      clearTimeout(timer);
      clearInterval(interval);
      readyListeners.delete(onReady);
      aborter.abort();
    }
  });
}
