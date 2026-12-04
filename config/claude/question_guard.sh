#!/bin/bash
# Claude Code PreToolUse hook for AskUserQuestion.
# Rule: one question per dialog, and one dialog per 60 s in a session.
# A dialog with 2 or more questions is refused, with the fix in the reason.
# A dialog asked sooner is not refused: this hook sleeps until the 60 s are over,
# then lets it through. Each dialog shown is logged as one line {ts, session_id}.
# The hook timeout in settings.json must stay above 60 s.
#
# stdin: the hook payload (JSON). Test: QUESTION_LOG=FILE question_guard.sh < payload.json

case "${1:-}" in -h|--help) sed -n '2s/^# \{0,1\}//p' "$0"; exit 0;; help) sed -n '2,/^[^#]/s/^# \{0,1\}//p' "$0"; exit 0;; esac

LOG="${QUESTION_LOG:-$HOME/.claude/question_log.jsonl}"
GAP=60
FORMAT="%Y-%m-%dT%H:%M:%S%z"

deny() {
    jq -cn --arg reason "$1" '{hookSpecificOutput: {hookEventName: "PreToolUse",
        permissionDecision: "deny", permissionDecisionReason: $reason}}'
    exit 0
}

input=$(cat)
session=$(jq -r '.session_id // ""' <<<"$input")
count=$(jq -r '.tool_input.questions | length' <<<"$input" 2>/dev/null)
now=$(date +%s)

if [ "${count:-1}" -gt 1 ]; then
    deny "Question rule: 1 question per dialog, this one has $count. Call AskUserQuestion again with only the first question; ask the others after it, one dialog each; a dialog asked within $GAP s waits by itself."
fi

last=""
if [ -f "$LOG" ]; then
    last=$(jq -r --arg s "$session" 'select(.session_id == $s) | .ts' "$LOG" 2>/dev/null | tail -1)
fi
if [ -n "$last" ]; then
    then_s=$(date -j -f "$FORMAT" "$last" +%s 2>/dev/null)
    if [ -n "$then_s" ] && [ $((now - then_s)) -lt "$GAP" ]; then
        sleep $((GAP - now + then_s))
        now=$(date +%s)
    fi
fi

jq -cn --arg ts "$(date -r "$now" +"$FORMAT")" --arg s "$session" \
    '{ts: $ts, session_id: $s}' >>"$LOG"
exit 0
