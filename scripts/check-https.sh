#!/usr/bin/env bash
# American BMS — HTTPS health check
# Usage:
#   ./scripts/check-https.sh          # check only
#   ./scripts/check-https.sh --fix    # also re-enable Enforce HTTPS if it is off (needs gh CLI)
set -u

DOMAIN="americanbms.com"
REPO="shailupreti/AmericanBMS"
FAIL=0

echo "== 1. HTTPS reachability =="
if curl -sSf -o /dev/null --max-time 20 "https://$DOMAIN/"; then
    echo "OK: https://$DOMAIN/ loads"
else
    echo "FAIL: https://$DOMAIN/ did not load"
    FAIL=1
fi

echo
echo "== 2. Certificate =="
NOTAFTER=$(echo | openssl s_client -servername "$DOMAIN" -connect "$DOMAIN:443" 2>/dev/null \
    | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
if [ -n "$NOTAFTER" ]; then
    # macOS date first, GNU date fallback
    END=$(date -j -f "%b %d %T %Y %Z" "$NOTAFTER" +%s 2>/dev/null || date -d "$NOTAFTER" +%s)
    DAYS=$(( (END - $(date +%s)) / 86400 ))
    echo "Certificate expires: $NOTAFTER ($DAYS days left)"
    if [ "$DAYS" -lt 14 ]; then
        echo "WARN: certificate expires in under 14 days"
        FAIL=1
    fi
else
    echo "FAIL: could not read certificate"
    FAIL=1
fi

echo
echo "== 3. http:// must redirect to https:// =="
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "http://$DOMAIN/")
if [ "$CODE" = "301" ] || [ "$CODE" = "302" ]; then
    echo "OK: http://$DOMAIN/ returns $CODE redirect"
else
    echo "FAIL: http://$DOMAIN/ returns $CODE (should be 301) — Enforce HTTPS is likely OFF"
    FAIL=1
    if [ "${1:-}" = "--fix" ] && command -v gh >/dev/null; then
        echo "Re-enabling Enforce HTTPS via GitHub API..."
        printf '{"cname":"%s","https_enforced":true}' "$DOMAIN" \
            | gh api -X PUT "repos/$REPO/pages" --input - && echo "Done. Re-check in a minute."
    fi
fi

echo
echo "== 4. GitHub Pages settings (needs gh CLI) =="
if command -v gh >/dev/null; then
    gh api "repos/$REPO/pages" \
        --jq '"cname: \(.cname)  https_enforced: \(.https_enforced)  cert: \(.https_certificate.state)"' \
        || echo "WARN: could not read Pages settings"
else
    echo "gh CLI not installed — skipped"
fi

echo
if [ "$FAIL" -eq 0 ]; then
    echo "ALL CHECKS PASSED — site shows as secure."
else
    echo "PROBLEMS FOUND — see FAIL lines above. Run with --fix to re-enable Enforce HTTPS."
fi
exit "$FAIL"
