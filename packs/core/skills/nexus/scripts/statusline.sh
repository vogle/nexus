#!/bin/sh
# Nexus status line: print this session's Nexus line, or nothing.
#
# state.mjs writes <project>/.nexus/.local/state/<session>.line as five lines:
# expiry (epoch seconds), the branch it was written on, the check result
# (pass, fail, running or empty), the text before it, the note after it.
# This runs on every status line refresh, so it starts no process but `date`:
# shell string handling instead of sed, .git/HEAD read directly instead of git.
#
# Icons: $nexus_icons is `nerd` (Nerd Font: md-compass_outline U+F018C, then
# md-check U+F012C, md-close U+F0156, md-timer_sand U+F051F in green, red and
# yellow) or `emoji` (the default: 🧭, then ✅ ❌ ⏳). $nexus_icon replaces the
# first icon alone.
#
# Two ways to run it:
#   sourced by the command install-statusline writes, with $nexus_project and
#   $input (Claude Code's status line JSON) already set;
#   sh statusline.sh <project>   with the JSON on stdin.
# Prints nothing when anything is missing, expired or on another branch.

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
    && IFS= read -r nexus_text && IFS= read -r nexus_note; } < "$nexus_file" || return 0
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
  [ -n "$nexus_text" ] || return 0
  nexus_color=
  if [ "${nexus_icons:-emoji}" = nerd ]; then
    nexus_lead=${nexus_icon:-󰆌}
    case $nexus_checks in
      pass) nexus_mark=󰄬 nexus_color=32 ;;
      fail) nexus_mark=󰅖 nexus_color=31 ;;
      running) nexus_mark=󰔟 nexus_color=33 ;;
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
  [ -z "$nexus_note" ] || nexus_note=" · $nexus_note"
  if [ -z "$nexus_mark" ]; then
    printf '%s %s%s\n' "$nexus_lead" "$nexus_text" "$nexus_note"
  elif [ -n "$nexus_color" ]; then
    printf '%s %s · \033[%sm%s\033[0m%s\n' "$nexus_lead" "$nexus_text" "$nexus_color" "$nexus_mark" "$nexus_note"
  else
    printf '%s %s · %s%s\n' "$nexus_lead" "$nexus_text" "$nexus_mark" "$nexus_note"
  fi
  return 0
}

if [ -n "${nexus_project:-}" ]; then
  nexus_line "$nexus_project" "${input:-}"
else
  nexus_line "${1:-}" "$(cat)"
fi
