#!/usr/bin/env bash
set -euo pipefail

url="http://127.0.0.1:${PORT:-8787}/ag-ui/codex"
thread=$(node -p 'crypto.randomUUID()')
model=${CODEX_TEST_MODEL:-gpt-5.6-luna}
request() {
  printf 'Authorization: Bearer %s\n' "${BRIDGE_TOKEN:-}" |
    curl -q --noproxy '*' --fail-with-body --silent --show-error --no-buffer \
      --connect-timeout 3 --header @- "$@"
}
cleanup() {
  request --max-time 5 -X DELETE "$url/threads/$thread" >/dev/null || echo '会话清理失败' >&2
}
trap cleanup EXIT
body=$(node -e '
  const [threadId, model] = process.argv.slice(1)
  console.log(JSON.stringify({
    threadId, runId:crypto.randomUUID(), forwardedProps:{model},
    messages:[{id:"1",role:"user",content:"请不要调用工具，只回复 CODEX_OK"}],
    tools:[], context:[], state:{}
  }))' "$thread" "$model")

request --max-time 120 "$url" -H 'Content-Type: application/json' \
  -H 'Accept: text/event-stream' --data-binary "$body" |
node --input-type=module -e '
  import {createInterface} from "node:readline"
  let reply = "", finished = false, error
  for await (const line of createInterface({input:process.stdin})) {
    console.log(line)
    if (!line.startsWith("data:")) continue
    const event = JSON.parse(line.slice(5))
    if (event.type === "TEXT_MESSAGE_CONTENT") reply += event.delta
    if (event.type === "RUN_ERROR") error = event.message || "RUN_ERROR"
    if (event.type === "RUN_FINISHED") finished = event.result?.stopReason === "end_turn"
  }
  if (error || !finished || reply.trim() !== "CODEX_OK") {
    console.error("测试失败", error || "未收到完整的 CODEX_OK 回复")
    process.exitCode = 1
  } else console.log("Codex curl 测试通过")
'
