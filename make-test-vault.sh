#!/bin/sh
# Creates test-vault/ (or the folder given) with sample notes and the built plugin linked in.
set -eu
cd "$(dirname "$0")"
V=${1:-test-vault}
[ -e "$V" ] && { echo "$V already exists; remove it first to start over."; exit 1; }
mkdir -p "$V/.obsidian/plugins/year-line" "$V/2_Projects" "$V/1_Journal/Events" "$V/5_Archive" "$V/99_System/Templates"
for f in main.js manifest.json styles.css; do ln -s "../../../../dist/$f" "$V/.obsidian/plugins/year-line/$f"; done
cp tests/settings.json "$V/.obsidian/plugins/year-line/data.json"
echo '["year-line"]' > "$V/.obsidian/community-plugins.json"
project() { printf -- '---\ntype: project\narea: %s\nstatus: active\nstart-date: %s\ndeadline: %s\n---\n# %s\n' "$3" "$4" "$5" "$2" > "$V/$1/Project - $2.md"; }
event() { { printf -- '---\ntype: event\nstart-date: %s\n' "$2"; [ -z "$3" ] || printf 'end-date: %s\n' "$3"; [ -z "$4" ] || printf 'category: %s\n' "$4"; echo ---; } > "$V/1_Journal/Events/$1.md"; }
project 2_Projects "Winter work abroad" Work 2026-12-28 2027-02-19
project 2_Projects "Half marathon" Health 2027-03-15 2027-05-14
project 2_Projects "Fix the van" Personal 2027-04-06 ""
project 2_Projects "New kitchen" Personal 2027-09-06 2027-11-12
project 5_Archive "Climbing trip" Personal 2027-01-08 2027-01-16
event "Mum's 70th birthday" 2027-03-05 "" Personal
event "Week off" 2027-04-19 2027-04-25 Personal
event "Friends visiting" 2027-05-12 2027-05-17 Personal
event "Dentist" 2027-10-20 "" Health
event "Conference talk" 2027-08-24 "" Work
event "New Year's Eve party" 2027-12-31 "" Personal
event "Backwards" 2027-06-10 2027-06-01 ""
event "Not a date" "next week" "" ""
printf -- '---\ntype: event\nyl-sometime: 2027-06\ncategory: Health\n---\n' > "$V/1_Journal/Events/Try a new sport.md"
mkdir -p "$V/3_Areas/Finances"
for a in Work Health Hobbies; do echo "# $a" > "$V/3_Areas/Area - $a.md"; done
echo "# Finances" > "$V/3_Areas/Finances/Finances.md"
echo "# Budget" > "$V/3_Areas/Finances/Budget.md"
cat > "$V/2_Projects/Project - Learn Spanish.md" <<'T'
---
type: project
area: "[[Area - Hobbies]]"
status: on hold (no time now; pick up in spring)
start-date:
deadline:
tags:
  - "#project"
---
# 🚀 Learn Spanish

### 🏆 Main Goal: Hold a ten minute conversation

## ✅ Progress

# TODOs:
T
cat > "$V/4_Study notes.md" <<'T'
---
start-date: 2027-02-02
---
Has a date, but is neither a project nor an event.
T
cat > "$V/99_System/Templates/project_template.md" <<'T'
---
type: project
area:
status: idea
start-date:
deadline:
tags:
  - "#project"
---
# {{title}}

**Done when:**

## Milestones
- [ ] 

## Notes

## Log
- {{date}}: created

## Outcome
T
