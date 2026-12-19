import { hello } from "./hello.js";

const alice = await hello(crypto.randomUUID(), "Alice");
console.log(alice.result);

const others = await Promise.all([
  hello(crypto.randomUUID(), "Bob"),
  hello(crypto.randomUUID(), "Carol"),
  hello(crypto.randomUUID(), "Dave"),
]);
for (const job of others) console.log(job.result);
