# api1

`PUT` / `GET https://demo.ready-bell.com/api1/{uuid}`, AWS region `eu-central-1`.

```sh
curl -X PUT -H 'Content-Type: application/json' -d '{"name":"sam"}' https://demo.ready-bell.com/api1/$(uuidgen)
# {"name":"sam","started":"…","finished":null,"status":"IN_PROGRESS","result":null}
```

`GET` returns the same object; once `api1_processor` has run, `status` is `COMPLETED` and `result` is
`Hello sam`. The first `PUT` answers `201`; a repeated `PUT` changes nothing and answers `200` with the
current state. `400`: bad uuid or `name`; `404`: unknown uuid; `429`: rate limit.

The first `PUT` starts `api1_processor` asynchronously with `{uuid, name}`. After writing `response.json`
it sends the UDP packet `Notify {uuid}` to `ready-bell.com:3137`, so a client that sent `Listen {uuid} 120`
there gets `Ready {uuid}` and can `GET` the result at once (try it with `nc -u ready-bell.com 3137`).
A failed send is only logged.

## Resources

| What | Name | Notes |
|---|---|---|
| API Gateway REST API | `ready-bell-demo-api1` | stage `prod`, mapped to `demo.ready-bell.com`; throttling 5 req/s, burst 5; default `execute-api` endpoint disabled |
| Lambda | `api1_handler` | [handler/index.mjs](handler/index.mjs); role `api1_handler-role`, [iam/handler-policy.json](iam/handler-policy.json) |
| Lambda | `api1_processor` | [processor/index.mjs](processor/index.mjs); role `api1_processor-role`, [iam/processor-policy.json](iam/processor-policy.json) |
| S3 bucket | `ready-bell-demo` | `api1/{uuid}/request.json` and `response.json`; lifecycle rule deletes every object after 1 day |

Both Lambdas: Node.js 24, arm64, 128 MB, 10 s timeout, no dependencies (AWS SDK v3 comes with the runtime).
Their CloudWatch log groups `/aws/lambda/api1_handler` and `/aws/lambda/api1_processor` keep logs 90 days.

## Update code

From the repository root:

```sh
for f in handler processor; do
  (cd aws/api1/$f && zip -X -o /tmp/api1_$f.zip index.mjs) && \
    aws lambda update-function-code --function-name api1_$f --zip-file fileb:///tmp/api1_$f.zip
done
```

## Limits

The account allows 10 concurrent Lambda executions. Under a burst some requests can get past API Gateway
throttling and then fail with `500` when Lambda throttles them; no task is lost, since the processor runs
asynchronously and is retried.
