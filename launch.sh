#!/bin/bash
PORT=7734

HOUR=$(TZ=Europe/Brussels date +%H)
if (( 10#$HOUR < 10 || 10#$HOUR >= 18 )); then exit 0; fi

/usr/bin/open "http://127.0.0.1:$PORT"
