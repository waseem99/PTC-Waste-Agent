#!/bin/sh
# Download and verify the official Microsoft repository key in a disposable
# build stage (or the existing vendor host installer when needed).
set -eu
. /etc/os-release
test "$ID" = debian
case "$VERSION_ID" in
  11|12) key=microsoft.asc; fingerprint=BC528686B50D79E339D3721CEB3E94ADBE1229CF ;;
  13) key=microsoft-2025.asc; fingerprint=AA86F75E427A19DD33346403EE4D7792F748182B ;;
  *) echo "Unsupported Debian base; review required" >&2; exit 1 ;;
esac
out="${1:?fresh output directory required}"
test ! -e "$out"
mkdir -m 755 "$out"
apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update
apt-get install -y --no-install-recommends ca-certificates curl gnupg
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
chmod 700 "$tmp"
curl --fail --silent --show-error --location --retry 3 --retry-all-errors --retry-delay 2 -o "$tmp/key.asc" "https://packages.microsoft.com/keys/$key"
gpg --homedir "$tmp" --batch --show-keys --with-colons "$tmp/key.asc" > "$tmp/keys.txt"
test "$(awk -F: '$1=="pub"{n++} END{print n+0}' "$tmp/keys.txt")" = 1
test "$(awk -F: '$1=="fpr"{print $10;exit}' "$tmp/keys.txt")" = "$fingerprint"
gpg --homedir "$tmp" --batch --dearmor -o "$out/waste-microsoft.gpg" "$tmp/key.asc"
chmod 644 "$out/waste-microsoft.gpg"
printf '%s\n' "$VERSION_ID:$VERSION_CODENAME" > "$out/debian-version"
(cd "$out" && sha256sum waste-microsoft.gpg > key.sha256)
