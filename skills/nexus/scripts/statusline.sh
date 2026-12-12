#!/bin/sh
# Nexus status line: print this session's Nexus line, or nothing.
#
# state.mjs writes <project>/.nexus/.local/state/<session>.line as eight lines:
# expiry (epoch seconds), the branch it was written on, the check result (pass,
# fail, running or empty), PACK, STAGE (both in capitals), title, progress
# ("2/5 slices" or empty), note. This prints the non-empty parts joined by a gray
# " · ", each in its own 256-color: icon and PACK bold violet, STAGE bold sky
# blue, title light gray, progress amber, check mark green, red or yellow, note
# dim gray. A non-empty $NO_COLOR turns every color off.
# This runs on every status line refresh, so it starts no process but `date`:
# shell string handling instead of sed, .git/HEAD read directly instead of git.
#
# Icons: $nexus_icons is `nerd` (Nerd Font: md-compass_outline U+F018C, then
# md-check U+F012C, md-close U+F0156, md-timer_sand U+F051F) or `emoji` (the
# default: 🧭, then ✅ ❌ ⏳; an emoji ignores the color). $nexus_icon replaces
# the first icon alone.
#
# Two ways to run it:
#   sourced by the command install-statusline writes, with $nexus_project and
#   $input (Claude Code's status line JSON) already set;
#   sh statusline.sh <project>   with the JSON on stdin.
# Prints nothing when anything is missing, expired or on another branch.

# Print one part: in the color given as a 256-color SGR code, then reset. The
# data only ever goes in through %s, never into the format string.
nexus_put() {
  if [ -n "${NO_COLOR:-}" ]; then
    printf '%s' "$2"
  else
    printf '\033[%sm%s\033[0m' "$1" "$2"
  fi
}

# Print a part after a gray separator, unless it is empty or the first one.
nexus_part() {
  [ -n "$2" ] || return 0
  [ -z "$nexus_started" ] || nexus_put '38;5;246' ' · '
  nexus_started=1
  nexus_put "$1" "$2"
}

nexus_line() {
  nexus_root=$1
  nexus_json=$2
  [ -n "$nexus_root" ] || return 0
  nexus_rest=${nexus_json#*\"session_id\"}
  [ "$nexus_rest" != "$nexus_json" ] || return 0
  nexus_rest=${nexus_rest#*\"}
  nexus_sid=${nexus_rest%%\"*}
  case $nexus_sid in
    '' | .* | *[!A-Za-z0-9._-]*) return 0 ;;
  esac
  nexus_file=$nexus_root/.nexus/.local/state/$nexus_sid.line
  [ -f "$nexus_file" ] || return 0
  { IFS= read -r nexus_expires && IFS= read -r nexus_branch && IFS= read -r nexus_checks \
    && IFS= read -r nexus_pack && IFS= read -r nexus_stage && IFS= read -r nexus_title \
    && IFS= read -r nexus_progress && IFS= read -r nexus_note; } < "$nexus_file" || return 0
  case $nexus_expires in
    '' | *[!0-9]*) return 0 ;;
  esac
  [ "$(date +%s)" -lt "$nexus_expires" ] || return 0
  if [ -n "$nexus_branch" ] && [ -e "$nexus_root/.git" ]; then
    nexus_git=$nexus_root/.git
    if [ -f "$nexus_git" ]; then
      # A worktree or submodule: .git is a file that names the real folder.
      IFS= read -r nexus_git < "$nexus_git" || nexus_git=
      nexus_git=${nexus_git#gitdir: }
      case $nexus_git in
        /*) ;;
        *) nexus_git=$nexus_root/$nexus_git ;;
      esac
    fi
    nexus_head=
    [ -f "$nexus_git/HEAD" ] && IFS= read -r nexus_head < "$nexus_git/HEAD"
    case $nexus_head in
      "ref: refs/heads/"*) [ "${nexus_head#ref: refs/heads/}" = "$nexus_branch" ] || return 0 ;;
    esac
  fi
  [ -n "$nexus_pack" ] || return 0
  if [ "${nexus_icons:-emoji}" = nerd ]; then
    nexus_lead=${nexus_icon:-󰆌}
    case $nexus_checks in
      pass) nexus_mark=󰄬 ;;
      fail) nexus_mark=󰅖 ;;
      running) nexus_mark=󰔟 ;;
      *) nexus_mark= ;;
    esac
  else
    nexus_lead=${nexus_icon:-🧭}
    case $nexus_checks in
      pass) nexus_mark=✅ ;;
      fail) nexus_mark=❌ ;;
      running) nexus_mark=⏳ ;;
      *) nexus_mark= ;;
    esac
  fi
  case $nexus_checks in
    pass) nexus_markcolor='38;5;114' ;;
    fail) nexus_markcolor='38;5;203' ;;
    *) nexus_markcolor='38;5;221' ;;
  esac
  nexus_started=
  nexus_part '1;38;5;141' "$nexus_lead $nexus_pack"
  nexus_part '1;38;5;75' "$nexus_stage"
  nexus_part '38;5;252' "$nexus_title"
  nexus_part '38;5;179' "$nexus_progress"
  nexus_part "$nexus_markcolor" "$nexus_mark"
  nexus_part '38;5;245' "$nexus_note"
  printf '\n'
  return 0
}

if [ -n "${nexus_project:-}" ]; then
  nexus_line "$nexus_project" "${input:-}"
else
  nexus_line "${1:-}" "$(cat)"
fi
