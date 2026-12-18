FROM debian:stable-slim
RUN apt-get update -qq && apt-get install -y -qq sqlite3 >/dev/null
RUN printf '#!/bin/sh\nmkdir -p "$HOME/.Trash" && mv "$@" "$HOME/.Trash/"\n' > /usr/local/bin/trash && chmod +x /usr/local/bin/trash
COPY scripts/clear_history tests/run_tests.sh /t/
CMD ["/t/run_tests.sh"]
