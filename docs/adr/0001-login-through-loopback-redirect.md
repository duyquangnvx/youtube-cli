---
status: accepted
---

# Login uses OAuth with a loopback redirect, not the device flow

`yt auth login` runs Google's OAuth for installed apps: Authorization Code with PKCE on a `http://127.0.0.1` redirect (RFC 8252), asking for `youtube`, `youtube.force-ssl`, `yt-analytics.readonly` and `yt-analytics-monetary.readonly` in one consent. Google's device flow, which `fb` and agentcli's `oauth()` use, grants only `youtube` and `youtube.readonly` (https://developers.google.com/identity/protocols/oauth2/limited-input-device), and Comments need `youtube.force-ssl` and Insights `yt-analytics*`. The price is that login needs a browser on the machine running `yt`, which the user has.

## Consequences

- `yt` signs in through agentcli's `oauth()` and waits for three additions to it: the loopback grant beside the Device Grant (duyquangnvx/issues#160), one Token Set per account on a server (duyquangnvx/issues#161), and Token Sets in the OS credential store (duyquangnvx/issues#162).
- One grant acts as one Channel, picked at Google's channel picker, so each Channel holds its own Token Set, keyed by Channel id.
- The OAuth client is of Google's "Personal" user type, which skips verification and the 7-day token expiry of Testing; only the Google Account that created it can sign in, so every Channel is a Brand Account under that one account. Whether a Personal client accepts a Brand Account and these scopes is unconfirmed; if it fails with `client_user_mismatch`, the client becomes External in production, unverified, and this ADR records the result.
