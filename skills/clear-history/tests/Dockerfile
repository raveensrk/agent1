FROM debian:stable-slim
RUN apt-get update -qq && apt-get install -y -qq sqlite3 python3 >/dev/null
RUN printf '#!/bin/sh\nmkdir -p "$HOME/.Trash" || exit 1\nfor f; do d=$(mktemp -d "$HOME/.Trash/t.XXXXXX") && mv "$f" "$d/" || exit 1; done\n' > /usr/local/bin/trash && chmod +x /usr/local/bin/trash
COPY scripts/look scripts/checks.json /t/
COPY scripts/clear_history tests/run_tests.sh /t/
CMD ["/t/run_tests.sh"]
