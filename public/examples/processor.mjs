// Invoked asynchronously by api1_handler with {uuid, name}. Writes the result to api1/{uuid}/response.json,
// then sends "Notify {uuid}" to Ready Bell, so a client listening for this uuid learns the result is ready.
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import dgram from "node:dgram";

const s3 = new S3Client({});
const socket = dgram.createSocket("udp4");

export const handler = async ({ uuid, name }) => {
  await s3.send(new PutObjectCommand({
    Bucket: process.env.BUCKET,
    Key: `api1/${uuid}/response.json`,
    Body: JSON.stringify({ result: `Hello ${name}`, finished: new Date().toISOString() }),
    ContentType: "application/json",
  }));

  // Wait for the send: Lambda freezes the function once the handler returns.
  // A failed send is only logged: throwing would make Lambda run the whole job again.
  await new Promise(resolve => socket.send(`Notify ${uuid}`, 3137, "ready-bell.com", err => {
    if (err) console.error(`Notify ${uuid} failed:`, err);
    resolve();
  }));
};
