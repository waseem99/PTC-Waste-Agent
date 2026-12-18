#!/bin/sh
# Install ODBC 18 from the official signed Microsoft Debian repository.
# The private API gets the verified key from a separate disposable build stage;
# the Functions host retains its vendor-managed packages.
set -eu
. /etc/os-release
test "$ID" = debian
case "$VERSION_ID" in 11|12|13) ;; *) echo "Unsupported Debian base; review required" >&2; exit 1;; esac
test "$#" -le 1
apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update
if ! dpkg-query -W -f='${Status}' msodbcsql18 2>/dev/null | grep -q '^install ok installed$'; then
    # Prefer an existing official vendor configuration if present.
    if ! dpkg-query -W -f='${Status}' packages-microsoft-prod 2>/dev/null | grep -q '^install ok installed$'; then
        if [ "$#" = 1 ]; then
            # This input is the explicit COPY --from=odbc-key build artifact.
            # No network key retrieval, curl or gnupg installed in API runtime.
            keydir="$1"
        else
            tmp="$(mktemp -d)"
            trap 'rm -rf "$tmp"' EXIT
            keydir="$tmp/prepared"
            sh /tmp/prepare-odbc-key.sh "$keydir"
        fi
        test -s "$keydir/waste-microsoft.gpg"
        test "$(cat "$keydir/debian-version")" = "$VERSION_ID:$VERSION_CODENAME"
        (cd "$keydir" && sha256sum --strict -c key.sha256)
        install -D -m 644 "$keydir/waste-microsoft.gpg" /usr/share/keyrings/waste-microsoft.gpg
        printf 'deb [arch=amd64 signed-by=/usr/share/keyrings/waste-microsoft.gpg] https://packages.microsoft.com/debian/%s/prod %s main\n' "$VERSION_ID" "$VERSION_CODENAME" > /etc/apt/sources.list.d/waste-microsoft.list
    fi
    apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update
    # Microsoft documents libgssapi-krb5-2 as required on slim Debian images.
    ACCEPT_EULA=Y apt-get -o Acquire::Retries=3 install -y --no-install-recommends ca-certificates msodbcsql18 unixodbc libgssapi-krb5-2
fi
odbcinst -q -d -n "ODBC Driver 18 for SQL Server"
# Driver registration alone does not prove that the shared library can load.
driver="$(odbcinst -q -d -n 'ODBC Driver 18 for SQL Server' | sed -n 's/^Driver=//p')"
test -f "$driver"
links="$(ldd "$driver")"
printf '%s\n' "$links"
if printf '%s\n' "$links" | grep -q 'not found'; then
    echo "ODBC driver has unresolved shared-library dependencies" >&2
    exit 1
fi
rm -rf /var/lib/apt/lists/*
