#!/usr/bin/env bash
# KAN-9641: a browser that had the previous build open still asks for its hashed files under /assets, and
# each deploy replaces the whole release, so those 404 ("Muon3D couldn't load"). The server script is not in
# this repository, so the deploy carries the recent hashed files inside the tarball instead.
#
# usage: carry-assets.sh <dist-dir> <store-dir> <deploy-id>
#   <store-dir> is restored from / saved to actions/cache between deploys. It holds files/<path under
#   <dist-dir>/assets> and manifest.tsv (deploy id, unix time, path): which deploy brought which file.
# Kept: the files of the last KEEP_DEPLOYS deploys (this one included, default 3), and nothing older than
# MAX_AGE_SECONDS (default 7 days). That bounds the store to about three builds of hashed assets.
# Old files are copied into <dist-dir>/assets with cp -n: a new file is never overwritten (hashed names do not
# collide anyway). Files are only ever regular files; index.html is untouched and stays the new one.
set -euo pipefail

dist="${1:?dist dir}"; store="${2:?store dir}"; deploy="${3:?deploy id}"
keep_deploys="${KEEP_DEPLOYS:-3}"
max_age="${MAX_AGE_SECONDS:-604800}"
now="$(date +%s)"
assets="${dist}/assets"
manifest="${store}/manifest.tsv"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

if [ ! -d "$assets" ]; then echo "carry-assets: no ${assets}, nothing to do"; exit 0; fi
mkdir -p "${store}/files"
touch "$manifest"

# Never trust a restored store: no links, and no paths that leave the assets folder.
find "${store}/files" -type l -delete
awk -F'\t' 'NF == 3 && $3 !~ /^\// && $3 !~ /(^|\/)\.\.(\/|$)/' "$manifest" > "${work}/manifest.clean"

# This build's own files, before anything is carried in.
(cd "$assets" && find . -type f | sed 's|^\./||' | LC_ALL=C sort) > "${work}/new.txt"
new_count="$(wc -l < "${work}/new.txt" | tr -d ' ')"

# The previous deploys to keep: newest first, young enough, one fewer than the limit (this build is the last).
awk -F'\t' -v d="$deploy" -v now="$now" -v age="$max_age" \
  '$1 != d && now - $2 <= age { if (!($1 in t) || $2 > t[$1]) t[$1] = $2 } END { for (i in t) print t[i], i }' \
  "${work}/manifest.clean" | sort -rn | head -n "$((keep_deploys - 1))" | cut -d' ' -f2 > "${work}/ids.txt"
awk -F'\t' -v now="$now" -v age="$max_age" 'NR == FNR { k[$1] = 1; next } ($1 in k) && now - $2 <= age' \
  "${work}/ids.txt" "${work}/manifest.clean" > "${work}/manifest.kept"

# Files to keep: named by a kept deploy and actually in the store.
cut -f3 "${work}/manifest.kept" | LC_ALL=C sort -u > "${work}/keep.txt"
(cd "${store}/files" && find . -type f | sed 's|^\./||' | LC_ALL=C sort) > "${work}/have.txt"
LC_ALL=C comm -12 "${work}/keep.txt" "${work}/have.txt" > "${work}/carry.txt"
LC_ALL=C comm -23 "${work}/have.txt" "${work}/keep.txt" > "${work}/prune.txt"

pruned=0
while IFS= read -r rel; do
  rm -f -- "${store}/files/${rel}"; pruned=$((pruned + 1))
done < "${work}/prune.txt"
find "${store}/files" -mindepth 1 -type d -empty -delete 2>/dev/null || true

carried=0
while IFS= read -r rel; do
  [ -n "$rel" ] || continue
  if [ -e "${assets}/${rel}" ]; then continue; fi
  mkdir -p "$(dirname "${assets}/${rel}")"
  cp -n -- "${store}/files/${rel}" "${assets}/${rel}"
  carried=$((carried + 1))
done < "${work}/carry.txt"

# Save this build's files and rewrite the manifest for the next deploy.
while IFS= read -r rel; do
  [ -n "$rel" ] || continue
  mkdir -p "$(dirname "${store}/files/${rel}")"
  cp -n -- "${assets}/${rel}" "${store}/files/${rel}"
  printf '%s\t%s\t%s\n' "$deploy" "$now" "$rel" >> "${work}/manifest.kept"
done < "${work}/new.txt"
cp "${work}/manifest.kept" "$manifest"

echo "carry-assets: carried ${carried}, new ${new_count}, pruned ${pruned} (store: $(du -sk "$store" | cut -f1) KiB)"
