#!/usr/bin/env bash
# GitHub Actions で生成した音声をコミットする。既定ブランチへは直接書き込まない。
set -euo pipefail
branch="${GITHUB_REF_NAME:?}"
default="$(git remote show origin | sed -n 's/.*HEAD branch: //p')"
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git add audio/clips audio/failed.json audio/requests.json audio/km-recipes.json content/audio-manifest.json
if git diff --cached --quiet; then echo '変更なし'; exit 0; fi
git commit -q -m "$1"
if [ "$branch" = "$default" ]; then
  git fetch -q origin audio-update || true
  git push origin HEAD:refs/heads/audio-update || { echo 'audio-update ブランチが古い状態で残っています。GitHub上で削除してから、もう一度実行してください。'; exit 1; }
  echo 'audio-update ブランチに保存しました。プルリクエストを作り、マージしてください。' >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
else
  git pull -q --rebase origin "$branch"
  git push origin "HEAD:refs/heads/$branch"
fi
