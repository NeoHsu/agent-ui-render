#!/usr/bin/env bash

find_chrome() {
	local chrome="${CHROME_BIN:-}"
	local candidate
	if [[ -n "$chrome" ]]; then
		printf '%s\n' "$chrome"
		return
	fi
	for candidate in \
		google-chrome \
		google-chrome-stable \
		chromium \
		chromium-browser \
		"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; do
		if command -v "$candidate" >/dev/null 2>&1; then
			command -v "$candidate"
			return
		fi
		if [[ -x "$candidate" ]]; then
			printf '%s\n' "$candidate"
			return
		fi
	done
}
