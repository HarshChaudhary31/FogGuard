#!/bin/sh
# Requires initdb and pg_ctl on PATH. Use only a fresh, private local socket.
set -eu
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGPORT PGOPTIONS
export PYTHONPATH="backend${PYTHONPATH:+:$PYTHONPATH}"
PGHOST=$(mktemp -d /tmp/fogguard-pg.XXXXXXXX)
export PGHOST
initdb -D "$PGHOST/data" -U postgres -A trust --locale=C --encoding=UTF8 > "$PGHOST/init.log"
pg_ctl -D "$PGHOST/data" -l "$PGHOST/log" -o "-k $PGHOST -c listen_addresses='' -c jit=off" -w start
trap 'pg_ctl -D "$PGHOST/data" -m fast -w stop' EXIT
python3 tests/postgres_local.py
