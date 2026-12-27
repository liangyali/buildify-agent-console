#!/bin/sh
exec "${STUDIO_PI_BIN:-pi}" --extension "$STUDIO_PI_EXTENSION" "$@"
