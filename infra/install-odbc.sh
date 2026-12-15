#!/bin/sh
# Official signed Microsoft Debian repository, no unverified mirrors or insecure TLS.
# Signing keys: https://learn.microsoft.com/en-us/linux/packages
set -eu
. /etc/os-release
test "$ID" = debian
case "$VERSION_ID" in
  11|12) key=microsoft.asc; fingerprint=BC528686B50D79E339D3721CEB3E94ADBE1229CF ;;
  13) key=microsoft-2025.asc; fingerprint=AA86F75E427A19DD33346403EE4D7792F748182B ;;
  *) echo "Unsupported Debian base; review required" >&2; exit 1 ;;
esac
apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update
if ! dpkg-query -W -f='${Status}' msodbcsql18 2>/dev/null | grep -q '^install ok installed$'; then
    # API only: remove temporary installer tools that were not present in the base.
    # Never remove vendor Functions host packages.
    temporary=""
    if [ "${WASTE_ODBC_EPHEMERAL_TOOLS:-0}" = 1 ]; then
        for package in curl gnupg; do
            if ! dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep -q '^install ok installed
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    chmod 700 "$tmp"
    # Prefer existing vendor configuration. Otherwise use the documented repository
    # with the distribution-specific signing key, whose fingerprint is pinned.
    if ! dpkg-query -W -f='${Status}' packages-microsoft-prod 2>/dev/null | grep -q '^install ok installed$'; then
        curl --fail --silent --show-error --location --retry 3 --retry-all-errors --retry-delay 2 -o "$tmp/key.asc" "https://packages.microsoft.com/keys/$key"
        gpg --homedir "$tmp" --batch --show-keys --with-colons "$tmp/key.asc" > "$tmp/keys.txt"
        test "$(awk -F: '$1=="pub"{n++} END{print n+0}' "$tmp/keys.txt")" = 1
        test "$(awk -F: '$1=="fpr"{print $10;exit}' "$tmp/keys.txt")" = "$fingerprint"
        mkdir -p /usr/share/keyrings
        gpg --homedir "$tmp" --batch --dearmor -o /usr/share/keyrings/waste-microsoft.gpg "$tmp/key.asc"
        chmod 644 /usr/share/keyrings/waste-microsoft.gpg
        printf 'deb [arch=amd64 signed-by=/usr/share/keyrings/waste-microsoft.gpg] https://packages.microsoft.com/debian/%s/prod %s main\n' "$VERSION_ID" "$VERSION_CODENAME" > /etc/apt/sources.list.d/waste-microsoft.list
    fi
    apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update
    ACCEPT_EULA=Y apt-get -o Acquire::Retries=3 install -y --no-install-recommends msodbcsql18 unixodbc
    if [ -n "$temporary" ]; then
        # Remove only installer packages; no autoremove of vendor dependencies.
        apt-get purge -y $temporary
    fi
fi
odbcinst -q -d -n "ODBC Driver 18 for SQL Server"
rm -rf /var/lib/apt/lists/*
; then
                temporary="$temporary $package"
            fi
        done
    fi
    apt-get install -y --no-install-recommends ca-certificates curl gnupg
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    chmod 700 "$tmp"
    # Prefer existing vendor configuration. Otherwise use the documented repository
    # with the distribution-specific signing key, whose fingerprint is pinned.
    if ! dpkg-query -W -f='${Status}' packages-microsoft-prod 2>/dev/null | grep -q '^install ok installed$'; then
        curl --fail --silent --show-error --location --retry 3 --retry-all-errors --retry-delay 2 -o "$tmp/key.asc" "https://packages.microsoft.com/keys/$key"
        gpg --homedir "$tmp" --batch --show-keys --with-colons "$tmp/key.asc" > "$tmp/keys.txt"
        test "$(awk -F: '$1=="pub"{n++} END{print n+0}' "$tmp/keys.txt")" = 1
        test "$(awk -F: '$1=="fpr"{print $10;exit}' "$tmp/keys.txt")" = "$fingerprint"
        mkdir -p /usr/share/keyrings
        gpg --homedir "$tmp" --batch --dearmor -o /usr/share/keyrings/waste-microsoft.gpg "$tmp/key.asc"
        chmod 644 /usr/share/keyrings/waste-microsoft.gpg
        printf 'deb [arch=amd64 signed-by=/usr/share/keyrings/waste-microsoft.gpg] https://packages.microsoft.com/debian/%s/prod %s main\n' "$VERSION_ID" "$VERSION_CODENAME" > /etc/apt/sources.list.d/waste-microsoft.list
    fi
    apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update
    ACCEPT_EULA=Y apt-get -o Acquire::Retries=3 install -y --no-install-recommends msodbcsql18 unixodbc
fi
odbcinst -q -d -n "ODBC Driver 18 for SQL Server"
rm -rf /var/lib/apt/lists/*
