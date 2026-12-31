#!/bin/sh
# Refresh installed packages from the base's signed configured repositories.
# No dist-upgrade, new distro, unauthenticated package or auto-removal.
set -eu
. /etc/os-release
test "$ID" = debian
case "$VERSION_ID" in 11|12|13) ;; *) echo "Unsupported OS base" >&2; exit 1;; esac
export DEBIAN_FRONTEND=noninteractive
apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update
apt-get -o Acquire::Retries=3 -y --no-install-recommends --with-new-pkgs upgrade
apt-get clean
rm -rf /var/lib/apt/lists/*
