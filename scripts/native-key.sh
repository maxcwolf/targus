#!/usr/bin/env bash
# For action.yml: prints a key that changes when the native part of the app in this folder does, or
# the Xcode that builds it. A change to JavaScript leaves it as it is. The workflow of `targus init` and
# the CircleCI guide make theirs of the same files.
set -euo pipefail

xcode=$(xcodebuild -version | awk 'NR==2 {print $3}')
if node -e "require.resolve('expo/package.json')" 2> /dev/null; then
  native=$(npx --no -- @expo/fingerprint fingerprint:generate --platform ios |
    node -p 'JSON.parse(fs.readFileSync(0, "utf8")).hash')
else
  # Too much rather than too little: an app that is built again costs minutes, an old one a wrong picture.
  native=$(git ls-files --stage -- \
    ':(top,glob)**/ios/**' ':(top,glob)**/cpp/**' ':(top)*.podspec' ':(top,glob)**/patches/**' \
    ':(top)*react-native.config.*' ':(top)*package.json' \
    ':(top)*yarn.lock' ':(top)*package-lock.json' ':(top)*pnpm-lock.yaml' ':(top)*bun.lock*')
fi
script=$(git hash-object scripts/build-ios-sim.sh)
echo "$xcode-$(printf '%s\n' "$native" "$script" | git hash-object --stdin)"
