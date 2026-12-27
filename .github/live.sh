echo "host is workers.dev: $(echo "$APP_URL" | grep -c workers.dev)"
hit() { name=$1; shift; ok=0; bad=""; t=""; for n in 1 2 3 4 5 6 7 8; do r=$(curl -s -o /tmp/b -w '%{http_code} %{time_total}' --max-time 40 "$@"); c=${r% *}; t="$t ${r#* }"; grep -q "error code: 1102\|Error 1102" /tmp/b && c=1102; case $c in 200|302|303|307|401|403) ok=$((ok+1));; *) bad="$bad $c";; esac; done; echo "RESULT $name: $ok/8 fine, last $c${bad:+, problems:$bad}, seconds:$t"; }
hit "sign-in page" "$APP_URL/login"
hit "dashboard, not signed in" "$APP_URL/"
hit "batch page, not signed in" "$APP_URL/batch"
hit "report without the secret" "$APP_URL/api/worker?report=1"
hit "work list" -H "Authorization: Bearer $CRON_SECRET" "$APP_URL/api/cron/pending"
hit "full report" -H "Authorization: Bearer $CRON_SECRET" "$APP_URL/api/worker?report=1"
curl -sI "$APP_URL/login" | tr -d '\r' | grep -iE "^(server|x-frame|strict|content-security|cache-control)" | sed 's/^/HEADER /'
