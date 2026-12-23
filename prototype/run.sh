export AGE=$1; node mock.cjs & M=$!
(cd /home/claude/osrs-tracker-web && HOST=localhost PORT=4200 API_INTERNAL_URL=http://127.0.0.1:9999 exec node dist/osrs-tracker-web/server/server.mjs >/tmp/proto/server.log 2>&1) & S=$!
sleep 5; NODE_PATH=${NP} node shoot.cjs "$2" "$3"; kill $M $S; wait 2>/dev/null
