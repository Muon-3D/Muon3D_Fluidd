#!/usr/bin/env bash
# Exercise the two patched nginx locations against a production build.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
tmp=$(mktemp -d)
port=${CONTROL_TEST_PORT:-18730}
conf=crates/muon-console/deploy/muon3d-https.conf
mkdir -p "$tmp/logs" "$tmp/$(dirname "$conf")"
trap 'if [[ -n ${pid:-} ]]; then kill "$pid" || true; wait "$pid" || true; fi; rm -rf "$tmp"' EXIT
cp "${CLOUD_REPO:-../muon-link-cloud}/$conf" "$tmp/$conf"
(cd "$tmp" && git apply "$root/server/control/muon-link-cloud.patch")
# Keep the real matches, rewrite and response headers. Serve dist directly
# instead of requiring the production TLS certificates and console upstream.
{
  cat <<CONFIG
daemon off;
pid nginx.pid;
error_log stderr;
events {}
http {
  client_body_temp_path body;
  proxy_temp_path proxy;
  fastcgi_temp_path fastcgi;
  uwsgi_temp_path uwsgi;
  scgi_temp_path scgi;
  access_log off;
  types { text/html html; text/javascript js; text/css css; font/woff2 woff2; application/wasm wasm; }
  server {
    listen 127.0.0.1:$port;
    server_name control.muon3d.com;
    root "$root/dist";
CONFIG
  sed -n '/^    location ~ \^\/(?!/,/^    }/p; /^    location ~ \^\/(?:index/,/^    }/p' "$tmp/$conf" |
    sed -e '/^ *proxy_/d' -e "s|/etc/nginx/snippets/control-csp.conf|$root/server/control/control-csp.conf|"
  echo '} }'
} > "$tmp/nginx.conf"
nginx -p "$tmp/" -c nginx.conf -e stderr &
pid=$!
url=http://127.0.0.1:$port
curl -fsS --retry 4 --retry-connrefused --retry-delay 1 "$url/" -o /dev/null
node server/control/check-csp.mjs "$url"
