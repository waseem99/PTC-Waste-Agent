#!/bin/sh
# Patch installed packages identified by the frozen scan, using only existing signed repositories.
# No distribution upgrade, package removals, unsigned repositories or unreviewed Microsoft host changes.
set -eu
. /etc/os-release
test "$ID" = debian
case "$VERSION_ID" in 12|13) ;; *) echo "Unsupported runtime distribution" >&2; exit 1;; esac
# Package families observed in the three frozen image scans (including transitive OS packages).
families='bsdutils gcc-14-base gcc-12-base libacl1 libblkid1 libc-bin libc6 libc-l10n locales libgcc-s1 liblastlog2-2 libmount1 libncursesw6 libsmartcols1 libsqlite3-0 libssl3t64 libssl3 libstdc++6 libtinfo6 libuuid1 login mount ncurses-base ncurses-bin openssl openssl-provider-legacy perl-base perl perl-modules-5.36 libperl5.36 util-linux util-linux-extra curl libcurl4 libcurl4t64 gzip libgssapi-krb5-2 libk5crypto3 libkrb5-3 libkrb5support0 krb5-locales libldap-2.5-0 libldap-common libpam-modules libpam-modules-bin libpam-runtime libpam0g libtasn1-6 zlib1g libglib2.0-0 libglib2.0-data libexpat1 libxml2 libauthen-sasl-perl libio-socket-ssl-perl cpp-12 libcups2 libfontenc1 libgomp1 libharfbuzz0b libhttp-date-perl libtiff6 libx11-6 libx11-data libx11-dev libx11-xcb1 libxi6 libxrender-dev libxrender1 libxtst6 wget xdg-utils xserver-common xvfb'
apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update
set --
for pkg in $families; do
  if dpkg-query -W -f='${Status}' "$pkg" 2>/dev/null | grep -qx 'install ok installed'; then
    set -- "$@" "$pkg"
  fi
done
test "$#" -gt 0
# APT resolves supported vendor candidates; no package is installed solely to patch an absent family.
# --no-remove fails closed if an upgrade requires removal. --only-upgrade skips absent packages.
DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::Retries=3 -y --no-install-recommends --no-remove --only-upgrade install "$@"
dpkg-query -W -f='${Package}\t${Version}\n' "$@"
rm -rf /var/lib/apt/lists/*
