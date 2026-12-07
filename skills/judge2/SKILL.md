---
name: judge2
metadata:
  scope: global
description: Score the given input 0-10 in a combination of factors: Performance, Code Quality, Design/Appearance and Ease of use. Read only - never changes the code it scores. 
argument-hint: "[text]"
---

# Judge

Score the given input 0-10 in a combination of factors: Performance, Code Quality, Design/Appearance and Ease of use. Read only - never changes the code it scores. 
Never change the code or the spec.

## What is scored

- **Behaviours**: does the code behave as each one says?
- **Invariants**: does each one hold?
- Performance
- Design and Appearance
- Code Quality
- Ease of use

## Score

- 0 to 10
- 9 or 10 passes

## Report

- **Gap**: anything short of 10. Write each as a short report.
- **Bug**: a gap where the code itself behaves wrongly. Repeat it word for word
  in bugs. A missing or weak test is a gap, never a bug.
- Improvements
- Notes

## Self Improvement

This skill is a self improving skill so once this skill is run. It will review itself and suggest improvements as tasks which can be added to task router.
