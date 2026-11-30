#!/bin/sh
# The source control CLIs (GitHub `gh`, GitLab `glab`, Gitea/Forgejo `tea`) into /usr/local/bin,
# each its official release pinned by version and checked against the sha256 below. Run by the
# Sandbox image (Containerfile) and the Hub's image (bezenti/Dockerfile), so both carry the same.
# To bump one: change its version and both sums, from that release's published checksums.
set -eu

GH_VERSION=2.106.0
GH_SHA256_AMD64=a476449fa9625413c54a3734eded62e9e480e49f421ff08e7f3b3879c059a033
GH_SHA256_ARM64=5e8a0c51e1a8345f36bd0b8bb88604b6a5388df16f3ab3e3b9b6d794fa223a67
GLAB_VERSION=1.133.0
GLAB_SHA256_AMD64=b17f858b8d700f1607f8ec02fe092a455da6a8dd18dac3eb6ccb09db1befd4bf
GLAB_SHA256_ARM64=a529fd254824b0f3f8d2350080c9b46633b67ff3e2b11455836d7a680c498b09
TEA_VERSION=0.16.0
TEA_SHA256_AMD64=92e0c966c98be0c6ca4c80b1912d08ff7887c7cb55e123542fa541842d875149
TEA_SHA256_ARM64=7ebeb8783ac0d69a1cac545e5a0d8f0c7dd7d6e943e73b32dfc051ef7686a60b

arch="$(dpkg --print-architecture)"
case "$arch" in
  amd64) gh_sum=$GH_SHA256_AMD64; glab_sum=$GLAB_SHA256_AMD64; tea_sum=$TEA_SHA256_AMD64 ;;
  arm64) gh_sum=$GH_SHA256_ARM64; glab_sum=$GLAB_SHA256_ARM64; tea_sum=$TEA_SHA256_ARM64 ;;
  *) echo "No source control CLI builds for $arch" >&2; exit 1 ;;
esac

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
fetch tea.xz "https://gitea.com/gitea/tea/releases/download/v${TEA_VERSION}/tea-${TEA_VERSION}-linux-${arch}.xz" "$tea_sum"
xz -dc tea.xz > tea

install -m 0755 gh glab tea /usr/local/bin/
gh --version | head -n 1
glab --version | head -n 1
tea --version | head -n 1
