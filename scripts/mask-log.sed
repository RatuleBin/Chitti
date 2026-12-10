# Takes log lines on stdin and removes anything that could be a credential, so a server log can be
# shown on GitHub. Used by scripts/vps-diagnose.sh (on the server) and .github/workflows/deploy.yml
# (on the runner). Usage:  sed -E -f scripts/mask-log.sed
#
# 1. colour codes, which PM2 adds to its output
s/\x1b\[[0-9;]*[A-Za-z]//g
# 2. the password in a connection string or URL: postgresql://user:secret@host -> postgresql://user:***@host
s#(://[^:/@ ]+):[^@ ]+@#\1:***@#g
# 3. a secret named in a URL or a message: ?apikey=abc -> ?apikey=***   token=abc -> token=***
s#(^|[?&; ])(token|key|apikey|api_key|secret|password|passwd|code|sig|signature)=[^&" ]+#\1\2=***#Ig
# 4. the access tokens in Chitti's own public links: /m/<token>, /share/<token> -> /m/***
#    (only up to the next slash, space or end, so that a folder such as /root/Chitti is left alone)
s#(/(m|r|s|j|share|support/view)/)[A-Za-z0-9_-]{8,}([?[:space:]"']|$)#\1***\3#g
# 5. anything long enough to be a key or a hash on its own
s#[A-Za-z0-9_-]{48,}#***#g
# 6. the address of the database or of any other machine (this server's own 127.0.0.1 is kept)
s/127\.0\.0\.1/THIS-SERVER/g
s/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/<address>/g
s/THIS-SERVER/127.0.0.1/g
