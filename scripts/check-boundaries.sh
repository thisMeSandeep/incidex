#!/usr/bin/env bash
# CLAUDE.md rule 1: business logic lives in packages/core, and only core touches the database.
# This fails if any other app or package imports the db package, a database driver, or
# reaches into another package by relative path (which would get past core's `exports` map
# and reach its unexported data.ts files).
#
# It matches import syntax, not bare names: apps/web/next.config.ts lists "@incidex/db" in
# transpilePackages (Next.js compiles core's dependency), and that is allowed.
#
# Run: bun run check:boundaries
set -uo pipefail
cd "$(dirname "$0")/.."

# Every app and package except core (which may use the database) and db (the database).
# New folders (apps/mcp, apps/realtime, packages/ai) are checked without editing this file.
dirs=()
for dir in apps/* packages/*; do
  case "$dir" in packages/core | packages/db) continue ;; esac
  [ -d "$dir" ] && dirs+=("$dir")
done

# Module names only core and db may use.
forbidden='@incidex/db|drizzle-orm|pg|postgres'

source_files=(
  --include='*.ts' --include='*.tsx' --include='*.mts' --include='*.cts'
  --include='*.js' --include='*.jsx' --include='*.mjs' --include='*.cjs'
)
skip_dirs=(
  --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=.turbo
  --exclude-dir=dist --exclude-dir=out --exclude-dir=coverage
)

# `from "x"`, `import "x"`, `import("x")`, `require("x")`, including subpaths ("x/y").
# POSIX classes only, so it behaves the same with macOS grep and GNU grep (CI).
import_of="(from|import|require)[[:space:]]*\(?[[:space:]]*[\"']"
db_import="${import_of}(${forbidden})(/[^\"']*)?[\"']"
relative_package_import="${import_of}\.\.?/[^\"']*packages/"
# A dependency entry in package.json: "drizzle-orm": "0.45.4"
db_dependency="[\"'](${forbidden})[\"'][[:space:]]*:"

failed=0

# grep exits 0 on a match, 1 on none, 2 on an error. Only 1 means clean.
run_check() {
  local title=$1
  shift
  local output status
  output=$(grep -rnE "$@")
  status=$?
  if [ "$status" -eq 0 ]; then
    echo "✗ ${title}:"
    echo "$output" | sed 's/^/    /'
    failed=1
  elif [ "$status" -ne 1 ]; then
    echo "✗ ${title}: grep failed (exit ${status})"
    failed=1
  fi
}

# Guard against passing because nothing was scanned (a renamed folder, a broken glob).
scanned=$(grep -rlE "${source_files[@]}" "${skip_dirs[@]}" '' "${dirs[@]}" | wc -l | tr -d ' ')
if [ "$scanned" -eq 0 ]; then
  echo "✗ No source files found in: ${dirs[*]}"
  exit 1
fi

run_check "Imports the database outside packages/core" \
  "${source_files[@]}" "${skip_dirs[@]}" "$db_import" "${dirs[@]}"
run_check "Imports another package by relative path" \
  "${source_files[@]}" "${skip_dirs[@]}" "$relative_package_import" "${dirs[@]}"
run_check "Depends on the database outside packages/core" \
  --include='package.json' "${skip_dirs[@]}" "$db_dependency" "${dirs[@]}"

if [ "$failed" -ne 0 ]; then
  echo
  echo "Only packages/core may use the database (CLAUDE.md rule 1)."
  echo "Call a service exported from @incidex/core instead, or add one there."
  exit 1
fi

echo "✓ Boundaries hold: ${scanned} files in ${dirs[*]} use the database only through @incidex/core."
