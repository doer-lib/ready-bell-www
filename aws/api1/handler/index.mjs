// PUT/GET /api1/{uuid}
// PUT stores api1/{uuid}/request.json once and starts api1_processor with {uuid, name}; repeating it changes nothing.
// GET (and a repeated PUT) report the state from request.json and response.json.
import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";

const s3 = new S3Client({});
const lambda = new LambdaClient({});
const { BUCKET, PROCESSOR } = process.env;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ORIGIN = /^(https:\/\/www\.ready-bell\.com|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

export const handler = async (event) => {
  const origin = event.headers?.origin ?? event.headers?.Origin ?? "";
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    Vary: "Origin",
    ...(ORIGIN.test(origin) && {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "3600",
    }),
  };
  const reply = (statusCode, body) => ({ statusCode, headers, body: body === undefined ? "" : JSON.stringify(body) });

  if (event.httpMethod === "OPTIONS") return reply(204);

  const uuid = (event.pathParameters?.uuid ?? "").toLowerCase();
  if (!UUID.test(uuid)) return reply(400, { error: "uuid must be a UUID" });
  const prefix = `api1/${uuid}/`;

  if (event.httpMethod === "PUT") {
    let name;
    try {
      name = JSON.parse(event.body ?? "").name;
    } catch {}
    if (typeof name !== "string" || name.length < 1 || name.length > 100) {
      return reply(400, { error: 'body must be {"name": "<1-100 characters>"}' });
    }
    const request = { name, started: new Date().toISOString() };
    try {
      // IfNoneMatch: S3 refuses with 412 if request.json already exists, so only the first PUT gets past here.
      await s3.send(new PutObjectCommand({
        Bucket: BUCKET,
        Key: prefix + "request.json",
        Body: JSON.stringify(request),
        ContentType: "application/json",
        IfNoneMatch: "*",
      }));
      await lambda.send(new InvokeCommand({
        FunctionName: PROCESSOR,
        InvocationType: "Event",
        Payload: JSON.stringify({ uuid, name }),
      }));
      return reply(201, toState(request, null));
    } catch (e) {
      if (e.$metadata?.httpStatusCode !== 412) throw e;
      // Already created: answer like GET.
    }
  }

  const [request, response] = await Promise.all([
    readJson(prefix + "request.json"),
    readJson(prefix + "response.json"),
  ]);
  return request ? reply(200, toState(request, response)) : reply(404, { error: "not found" });
};

function toState(request, response) {
  return {
    name: request.name,
    started: request.started,
    finished: response?.finished ?? null,
    status: response ? "COMPLETED" : "IN_PROGRESS",
    result: response?.result ?? null,
  };
}

async function readJson(key) {
  try {
    const object = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    return JSON.parse(await object.Body.transformToString());
  } catch (e) {
    if (e.name === "NoSuchKey") return null;
    throw e;
  }
}
