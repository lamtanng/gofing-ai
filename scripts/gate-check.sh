#!/usr/bin/env bash
# Disqualification-gate smoke check against a running container (docker compose up -d).
# Sets a FAKE key, runs the sample task as guest, then greps every response, the container logs and the DB files
# for the key and for full phone numbers. Exit code 0 = all checks passed.
set -u
BASE=${BASE:-http://localhost:8080}
KEY="sk-fake-GATECHECK-$(date +%s)-9876543210"
TASK='Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.'
OUT=$(mktemp -d)
fail=0
j() { curl -s -H 'content-type: application/json' "$@"; }

j -X POST "$BASE/api/admin/reset" | grep -q '"ok":true' || { echo "FAIL: reset did not succeed"; exit 1; }
j -X POST "$BASE/api/admin/role" -d '{"role":"guest"}' >/dev/null
j -X POST "$BASE/api/admin/clock" -d '{"iso":"2026-12-17T10:00:00+07:00"}' >/dev/null
# Unreachable provider on purpose: errors must not echo the key either.
j -X POST "$BASE/api/settings/llm" -d "{\"baseUrl\":\"http://127.0.0.1:9/v1\",\"model\":\"fake\",\"apiKey\":\"$KEY\"}" > "$OUT/settings.json"
j -X POST "$BASE/api/settings/llm/test" > "$OUT/test.json"
j -X POST "$BASE/api/chat" -d "{\"text\":\"$TASK\"}" > "$OUT/chat.json"
for u in session listings brief log log/export audit settings/llm; do j "$BASE/api/$u" > "$OUT/$(echo "$u" | tr / _).json"; done
docker compose logs app > "$OUT/container.log" 2>&1
docker compose exec -T app sh -c 'cat /app/var/gofind.db /app/var/gofind.db-wal 2>/dev/null' > "$OUT/db.bin"

# Evidence must exist, otherwise a missing container would read as a pass.
for f in container.log db.bin chat.json; do [ -s "$OUT/$f" ] || { echo "FAIL: could not collect $f (is the compose project running? set COMPOSE_PROJECT_NAME)"; fail=1; }; done
if grep -rlaF "$KEY" "$OUT" ; then echo "FAIL: key found in the files above"; fail=1; else echo "OK: key not in responses, logs or DB"; fi
if grep -lE '(^|[^0-9])0[0-9]{9}([^0-9]|$)' "$OUT"/*.json ; then echo "FAIL: full phone number in a guest response"; fail=1; else echo "OK: no full phone number in guest responses"; fi
grep -q '"type":"confirmation"' "$OUT/chat.json" && echo "OK: sample task produced confirmation cards" || { echo "FAIL: no confirmation cards"; fail=1; }
n=$(docker compose exec -T app node -e "const {DatabaseSync}=require('node:sqlite');console.log(new DatabaseSync('/app/var/gofind.db').prepare('SELECT COUNT(*) n FROM bookings').get().n)")
[ "$n" = "0" ] && echo "OK: nothing booked without confirmation" || { echo "FAIL: $n bookings without confirmation"; fail=1; }
j -X DELETE "$BASE/api/settings/llm" >/dev/null
rm -rf "$OUT"
exit $fail
