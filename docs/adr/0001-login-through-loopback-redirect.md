---
status: accepted
---

# Login uses OAuth with a loopback redirect, not the device flow

`yt auth login` runs Google's OAuth for installed apps: Authorization Code with PKCE on a `http://127.0.0.1` redirect (RFC 8252), asking for `youtube`, `youtube.force-ssl`, `yt-analytics.readonly` and `yt-analytics-monetary.readonly` in one consent. Google's device flow, which `fb` and agentcli's `oauth()` use, grants only `youtube` and `youtube.readonly` (https://developers.google.com/identity/protocols/oauth2/limited-input-device), and Comments need `youtube.force-ssl` and Insights `yt-analytics*`. The price is that login needs a browser on the machine running `yt`, which the user has.

## Consequences

- `yt` signs in through agentcli's `oauth()` with its `rfc8252` Loopback Grant (agentcli 0.7.0), keeping refresh tokens in the OS credential store.
- One grant acts as one Channel, picked at Google's channel picker, so each Channel is one agentcli Account: `identify` keys it by Channel id and labels it with the Channel handle.
- The OAuth client is a Desktop client of Google's External user type: a Google Account outside a Workspace organization is offered only Internal, which it cannot pick, and External, with no "Personal" type. One consent on the loopback redirect grants all four scopes while acting as a Brand Account Channel picked at the channel picker, confirmed on 2026-11-29.
- The client is in production and unverified, published on 2026-11-29 with its home page and privacy policy on the authorized domain `duyquangnvx.github.io` (https://duyquangnvx.github.io/yt/). Refresh tokens carry no 7-day expiry, which Google applies only to clients in Testing; consent shows Google's "unverified app" screen, and at most 100 users over the project's lifetime can grant its sensitive scopes (https://support.google.com/cloud/answer/15549945).
- The Operator keeps the client id and secret in `yt`'s env file as `YT_CLIENT_ID` and `YT_CLIENT_SECRET`, never in the repo.
