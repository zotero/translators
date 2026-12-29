#!/usr/bin/env bash
set -euo pipefail

echo "::group::Setup"
DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
ROOT_DIR="$( dirname "$DIR" )"

. "$ROOT_DIR/helper.sh"

# Build connector
mkdir -p connectors
cd connectors

if [ -d .git ]; then
	git pull
else
	git clone https://github.com/zotero/zotero-connectors.git --depth 1 .
fi
git submodule update --init --depth 1
git -C src/utilities submodule update --init --depth 1 -- resource/schema/global
npm ci

# Read constants from the shared JS constants file
export CHROME_EXTENSION_KEY=$(node -e "import('$ROOT_DIR/constants.mjs').then(m => process.stdout.write(m.CHROME_EXTENSION_KEY))")
export ZOTERO_REPOSITORY_URL=$(node -e "import('$ROOT_DIR/constants.mjs').then(m => process.stdout.write(m.TRANSLATOR_SERVER_URL))")
export ZOTERO_ALWAYS_FETCH_FROM_REPOSITORY=1
./build.sh -p b -d
cd ..

echo "::endgroup::"

if [ $# -gt 0 ]; then
	translators="$*"
else
	translators="$(get_translators_to_check)"
	# An empty list makes the dependency regexp match every translator.
	# Exercise the connector with a local import when only tooling changed.
	if [ -z "$translators" ]; then
		echo "No changed translators. Testing the connector with the Bookmarks import."
		translators="Bookmarks.js"
	fi
fi

node browser-test.mjs "$translators"

