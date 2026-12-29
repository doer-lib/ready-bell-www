import dgram from "node:dgram";

const API = "https://demo.ready-bell.com/api1";
const uuid = crypto.randomUUID();

const socket = openUdpSocket();
sendToReadyBell(`Listen ${uuid} 60`);
const job = await submitJob(uuid, "Alice");
console.log(new Date(), job);
if (job.finished) {
  reportAndExit(job);
}
setTimeout(exitOnTimeout, 60000);
setInterval(() => poll(uuid), 15000);

function openUdpSocket() {
  const socket = dgram.createSocket("udp4");
  socket.on("message", msg => {
    const text = msg.toString().trim();
    console.log(new Date(), "UDP ->", text);
    const [command, uuid] = text.split(" ");
    if (command === "Ready") poll(uuid);
  });
  return socket;
}

function sendToReadyBell(packet) {
  console.log(new Date(), "UDP <-", packet);
  socket.send(packet, 3137, "ready-bell.com");
}

async function submitJob(uuid, name) {
  console.log(new Date(), `PUT ${API}/${uuid}`);
  const res = await fetch(`${API}/${uuid}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  return res.json();
}

async function checkJob(uuid) {
  console.log(new Date(), `GET ${API}/${uuid}`);
  const res = await fetch(`${API}/${uuid}`);
  return res.json();
}

async function poll(uuid) {
  const job = await checkJob(uuid);
  console.log(new Date(), job);
  if (job.finished) {
    reportAndExit(job);
  } else {
    sendToReadyBell(`Listen ${uuid} 60`);
  }
}

function reportAndExit(job) {
  console.log(new Date(), job.result);
  process.exit();
}

function exitOnTimeout() {
  console.error(new Date(), "Job is not finished in 60 s");
  process.exit(1);
}
