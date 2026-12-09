#!/bin/bash

set -euo pipefail

CONFIG_FILE=./safari/Config.xcconfig
VERSION=$(node -p "JSON.parse(require('node:fs').readFileSync('package.json', 'utf8')).version")
CURRENT_PROJECT_VERSION=$(sed -n 's/^CURRENT_PROJECT_VERSION = \(.*\)/\1/p' < "$CONFIG_FILE")
NEXT_PROJECT_VERSION=$((CURRENT_PROJECT_VERSION + 1))

npm run build
npx dot-json distribution/manifest.json version "\"$VERSION\"" --json

sed -i '' '/MARKETING_VERSION/d' "$CONFIG_FILE"
sed -i '' '/CURRENT_PROJECT_VERSION/d' "$CONFIG_FILE"

echo "MARKETING_VERSION = $VERSION" >> "$CONFIG_FILE"
echo "CURRENT_PROJECT_VERSION = $NEXT_PROJECT_VERSION" >> "$CONFIG_FILE"
