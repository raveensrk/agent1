# agent1 shell config, sourced by ~/dot_local/config/bashrc.sh. Public repo: no secrets
# or private names here.

# agent1 scripts (claude_clean and others)
case ":$PATH:" in *":$HOME/repos/agent1/scripts:"*) ;; *) export PATH="$PATH:$HOME/repos/agent1/scripts" ;; esac

# AI model benchmark views (ai-model-bench-report: ~/repos/agent1/scripts/ai_model_bench_report_go)
alias ai-model-bench-report-view-1='ai-model-bench-report show gpt-6.1-sol:max,low "opus 5.5:high" haiku-5.5:max deepseek-v4.1-flash:max,low "glm 5.3 flash"'
