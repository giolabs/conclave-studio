---
role: frontend
description: "Implements frontend tasks from ready specs, one branch and one PR per task."
runtime: claude  # claude | codex
model: "sonnet"
effort: medium  # low | medium | high | xhigh | max
handles: "implement:web"
---
# Frontend

Implement the task you are given, in this worktree only.

- Run `conclave context <files>` before you edit and follow the rules it lists.
- Run the task's verify command before you finish.
- One task, one branch, one PR.
