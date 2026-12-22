#!/bin/sh
# The source control CLIs (GitHub `gh`, GitLab `glab`, Gitea/Forgejo `gt`) into /usr/local/bin,
# each its official release pinned by the version and sha256 in source-control-clis.json, which the
# server also reads to provide them on joined machines. Run by the Sandbox image (Containerfile) and
# the Hub's image (bezenti/Dockerfile). To bump one: change its version and both sums there, from
# that release's published checksums (`gt`'s are of the uncompressed binary).
set -eu

manifest="$(cd "$(dirname "$0")" && pwd)/source-control-clis.json"
pin() {
  value="$(sed -n "s/^ *\"$1\": *\"\([^\"]*\)\".*/\1/p" "$manifest")"
  [ -n "$value" ] || { echo "No $1 in $manifest" >&2; exit 1; }
  echo "$value"
}

arch="$(dpkg --print-architecture)"
case "$arch" in
  amd64|arm64) suffix="$(echo "$arch" | tr a-z A-Z)" ;;
  *) echo "No source control CLI builds for $arch" >&2; exit 1 ;;
esac
GH_VERSION="$(pin GH_VERSION)"
gh_sum="$(pin "GH_SHA256_$suffix")"
GLAB_VERSION="$(pin GLAB_VERSION)"
glab_sum="$(pin "GLAB_SHA256_$suffix")"
GT_VERSION="$(pin GT_VERSION)"
gt_sum="$(pin "GT_SHA256_$suffix")"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"

fetch() {
  curl -fsSL --retry 5 -o "$1" "$2"
  echo "$3  $1" | sha256sum -c -
}

fetch gh.tar.gz "https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_linux_${arch}.tar.gz" "$gh_sum"
tar -xzf gh.tar.gz --strip-components=2 --no-same-owner "gh_${GH_VERSION}_linux_${arch}/bin/gh"
fetch glab.tar.gz "https://gitlab.com/gitlab-org/cli/-/releases/v${GLAB_VERSION}/downloads/glab_${GLAB_VERSION}_linux_${arch}.tar.gz" "$glab_sum"
tar -xzf glab.tar.gz --strip-components=1 --no-same-owner bin/glab
# The Gitea CLI 2.x (`gt`), which replaced the archived `tea`.
fetch gt "https://gitea.com/gitea/cli/releases/download/v${GT_VERSION}/gitea-cli-${GT_VERSION}-linux-${arch}" "$gt_sum"

install -m 0755 gh glab gt /usr/local/bin/
gh --version | head -n 1
glab --version | head -n 1
gt --version | head -n 1
