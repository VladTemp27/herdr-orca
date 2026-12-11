#!/bin/sh
# Prints Antigravity's quota (`agy usage --json`, one JSON line) and exits.
# The agy CLI authenticates itself; this script reads no tokens or files.
# Only `agy` is looked up: the IDE's own `antigravity` command would open a window.
#
# Exit: 0 = printed the reply, 127 = agy CLI not found, 1 = no reply in 15 s.
# Override the binary with HERDR_USAGE_ANTIGRAVITY_BIN.

AGY=$(command -v "${HERDR_USAGE_ANTIGRAVITY_BIN:-agy}" 2>/dev/null) || exit 127

dir=$(mktemp -d "${TMPDIR:-/tmp}/herdr-agy-usage.XXXXXX") || exit 1
out="$dir/out"
"$AGY" usage --json </dev/null >"$out" 2>/dev/null &
pid=$!

i=0
while [ "$i" -lt 75 ] && kill -0 "$pid" 2>/dev/null; do
  sleep 0.2
  i=$((i + 1))
done
kill "$pid" 2>/dev/null
wait "$pid" 2>/dev/null

status=1
if grep -q '"buckets"' "$out"; then cat "$out"; status=0; fi
rm -rf "$dir"
exit $status
