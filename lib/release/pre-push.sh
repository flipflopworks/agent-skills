#!/bin/sh
# release-checks pre-push hook: main and release move only through mise run push and mise run release
dir="$(git rev-parse --git-common-dir)/security-checks"
zero=0000000000000000000000000000000000000000
prefix=$(git config release-checks.tagPrefix)
gate=$(git config release-checks.gate)
status=0
while read -r lref lsha rref rsha; do
  case "$rref" in
    refs/heads/main) kind=push ;;
    refs/heads/release) kind=release ;;
    refs/tags/*)
      [ -n "$prefix" ] && [ "${rref#refs/tags/"$prefix"}" != "$rref" ] || continue
      kind=release ;;
    *) continue ;;
  esac
  name=${rref#refs/*/}
  if [ "$lsha" != "$zero" ]; then lsha=$(git rev-parse "$lsha^{commit}" 2>/dev/null || echo "$lsha"); fi
  if [ "$kind" = release ] && [ "$gate" = ci ]; then
    echo "pre-push: $name moves only through the release workflow; use mise run release" >&2
    status=1
  elif [ "$lsha" = "$zero" ]; then
    echo "pre-push: deleting $name is not allowed" >&2
    status=1
  elif [ ! -f "$dir/$lsha.$kind" ]; then
    echo "pre-push: $lsha has not passed the $kind check; use mise run $kind" >&2
    status=1
  elif [ "${rref#refs/tags/}" != "$rref" ] && [ "$rsha" != "$zero" ]; then
    echo "pre-push: release tag $name already exists and never moves" >&2
    status=1
  elif [ "$rsha" != "$zero" ] && ! git merge-base --is-ancestor "$rsha" "$lsha" 2>/dev/null; then
    echo "pre-push: the push to $name is not a fast-forward" >&2
    status=1
  fi
done
exit $status
