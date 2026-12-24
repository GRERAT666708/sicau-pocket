#!/usr/bin/env bash
# 服务器端一键拉取并部署（不需要本地传文件，适合只在 Workbench 里操作的情况）
#
#   bash pull-and-deploy.sh sicau-pocket.com
#   SKIP_APK=1 bash pull-and-deploy.sh sicau-pocket.com     # 先不上 APK，站点先跑起来
#
# 顺序刻意是「先让网站能打开，再补 APK」：
#   1. 拉仓库 → 2. 同步 → 3. 装 nginx 配置并 reload → 4. 下载 APK → 5. 自检
# GitHub release 下载在国内经常卡住，所以 APK 会依次试几个镜像，超时就跳下一个，
# 下载失败也不影响网站已经能打开。
#
# 幂等，可反复执行；以后发版只要在服务器上再跑一次。

set -euo pipefail

DOMAIN="${1:-sicau-pocket.com}"
REPO="GRERAT666708/sicau-pocket"
DIR="/var/www/sicau-pocket"
CONF="/etc/nginx/sites-available/${DOMAIN}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

if [[ "$(id -u)" != "0" ]]; then
  echo "请用 root 运行：sudo bash $0 $DOMAIN" >&2
  exit 1
fi

echo "== 1/5 拉取仓库 =="
curl -fsSL --max-time 60 "https://codeload.github.com/${REPO}/tar.gz/refs/heads/main" -o "$TMP/repo.tar.gz"
tar -xzf "$TMP/repo.tar.gz" -C "$TMP"
SRC="$(find "$TMP" -maxdepth 1 -type d -name 'sicau-pocket-*' | head -1)"
[[ -d "$SRC/site" ]] || { echo "✗ 压缩包里没有 site/ 目录" >&2; exit 1; }
echo "  ✓ $SRC/site"

echo "== 2/5 同步到 $DIR =="
mkdir -p "$DIR"
rsync -a --delete --exclude='/apk/' "$SRC/site/" "$DIR/"

echo "== 3/5 安装 nginx 配置 =="
# 一旦 certbot 把 443/证书/301 写进 $CONF，就绝不能再被模板覆盖，
# 否则每次部署都会把 HTTPS 和 http→https 跳转冲掉。
if [[ -s "$CONF" ]] && grep -q "ssl_certificate" "$CONF"; then
  echo "  · $CONF 已含 HTTPS 配置，保留不覆盖"
else
  sed -e "s/sicau-pocket\.com/${DOMAIN}/g" "$DIR/deploy/nginx-sicau-pocket.conf" > "$CONF"
  echo "  · 写入基础 HTTP 配置（还没签证书）"
fi
ln -sf "$CONF" "/etc/nginx/sites-enabled/${DOMAIN}"
# 已签证书时，额外装一个「80 → 443」跳转块（文件名 00- 保证优先匹配）
REDIRECT_CONF="/etc/nginx/sites-available/00-https-redirect"
if [[ -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]]; then
  sed -e "s/sicau-pocket\.com/${DOMAIN}/g" "$DIR/deploy/00-https-redirect.conf" > "$REDIRECT_CONF"
  ln -sf "$REDIRECT_CONF" "/etc/nginx/sites-enabled/00-https-redirect"
  echo "  · 已安装 http→https 跳转"
else
  echo "  · 还没签证书，跳过 http→https 跳转（签完再跑一次本脚本即可）"
fi
[[ -e /etc/nginx/sites-enabled/default ]] && rm -f /etc/nginx/sites-enabled/default || true

chown -R www-data:www-data "$DIR"
find "$DIR" -type d -exec chmod 755 {} \;
find "$DIR" -type f -exec chmod 644 {} \;

nginx -t
systemctl reload nginx
echo "  ✓ $CONF 已启用（这一步之后 http://<IP>/ 就能打开官网了）"

echo "== 4/5 下载安装包 =="
VERSION="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$DIR/app/version.json" | head -1)"
APK="$DIR/apk/sicau-pocket-latest.apk"
WANT_MD5="$(sed -n 's/.*"md5": *"\([0-9a-f]\{32\}\)".*/\1/p' "$DIR/app/version.json" | head -1)"
VERSIONED="$DIR/apk/sicau-pocket-${VERSION}.apk"

# 「本地包是不是就是 version.json 那一版」：大小 + md5 都对才算，光看 .apk-version 不够
apk_is_current() {
  [[ -s "$APK" ]] || return 1
  [[ "$(stat -c%s "$APK" 2>/dev/null || echo 0)" -gt 5000000 ]] || return 1
  if [[ -n "$WANT_MD5" ]]; then
    [[ "$(md5sum "$APK" | cut -d' ' -f1)" == "$WANT_MD5" ]] || return 1
  fi
  return 0
}

if [[ "${SKIP_APK:-0}" == "1" ]]; then
  echo "  · SKIP_APK=1，跳过"
elif [[ -z "$VERSION" ]]; then
  echo "  ! 读不到 version.json 里的版本号，跳过 APK"
elif apk_is_current; then
  echo "  · 已有 v$VERSION 的安装包且 md5 一致（$(du -h "$APK" | cut -f1)），跳过下载"
  cp -f "$APK" "$VERSIONED"
  printf '%s' "$VERSION" > "$DIR/apk/.apk-version"
else
  mkdir -p "$DIR/apk"
  ASSET="https://github.com/${REPO}/releases/download/v${VERSION}/sicau-pocket-v${VERSION}-arm64.apk"
  echo "  · v$VERSION"
  ok=0
  for prefix in "https://ghfast.top/" "https://gh-proxy.com/" ""; do
    url="${prefix}${ASSET}"
    echo "    试 ${prefix:-直连} ..."
    if curl -fL --max-time 300 --retry 1 -o "$APK.part" "$url" && [[ "$(stat -c%s "$APK.part" 2>/dev/null || echo 0)" -gt 5000000 ]]; then
      GOT="$(md5sum "$APK.part" | cut -d' ' -f1)"
      if [[ -n "$WANT_MD5" && "$WANT_MD5" != "$GOT" ]]; then
        echo "    ! md5 不一致（期望 $WANT_MD5，实际 $GOT），换下一个源"
        rm -f "$APK.part"
        continue
      fi
      mv "$APK.part" "$APK"
      cp "$APK" "$VERSIONED"
      printf '%s' "$VERSION" > "$DIR/apk/.apk-version"
      ok=1
      break
    fi
    rm -f "$APK.part"
  done
  if [[ "$ok" == "1" ]]; then
    echo "  ✓ APK $(du -h "$APK" | cut -f1)"
  else
    # 宁可 404 也不能拿旧包冒充新版本：版本号对不上就把 latest 挪走
    if [[ -s "$APK" && -n "$WANT_MD5" && "$(md5sum "$APK" | cut -d' ' -f1)" != "$WANT_MD5" ]]; then
      mv -f "$APK" "$APK.stale"
      echo "  ! 服务器上原有的 latest.apk 是旧包（md5 与 v$VERSION 不符），已改名 .stale，避免下载到旧版本" >&2
    fi
    echo "  ! APK 没下下来（下载页会 404，其它页面正常）" >&2
    echo "    可以稍后在本机执行：scp 本地包 root@<IP>:$DIR/apk/sicau-pocket-latest.apk" >&2
  fi
fi

# 只留最近两个版本化文件，避免 /apk/ 越堆越大（latest 永远保留）
if [[ -d "$DIR/apk" ]]; then
  { ls -1t "$DIR"/apk/sicau-pocket-[0-9]*.apk 2>/dev/null || true; } | tail -n +3 | while read -r f; do
    [[ -n "$f" ]] && rm -f "$f"
  done
fi

echo "== 5/5 自检 =="
systemctl is-active --quiet nginx && echo "  ✓ nginx running"
echo -n "  首页："; curl -sI --max-time 5 http://127.0.0.1/ | head -1
echo -n "  私有："; curl -sI --max-time 5 http://127.0.0.1/privacy.html | head -1
if [[ -s "$APK" ]]; then
  echo -n "  APK："; curl -sI --max-time 5 http://127.0.0.1/apk/sicau-pocket-latest.apk | grep -i content-type || true
  GOT_MD5="$(md5sum "$APK" | cut -d' ' -f1)"
  echo "  站点包：$(stat -c%s "$APK") 字节 · md5 $GOT_MD5"
  if [[ -n "$WANT_MD5" ]]; then
    if [[ "$GOT_MD5" == "$WANT_MD5" ]]; then
      echo "  ✓ 与 version.json（v$VERSION）一致"
    else
      echo "  ✗ 与 version.json（v$VERSION，md5 $WANT_MD5）不一致：用户会下到旧包" >&2
    fi
  fi
fi
echo
echo "下一步：浏览器开 http://<公网IP>/ 验收 → 解析域名（A 记录 @ 和 www）→ 备案 → certbot 上 HTTPS"
