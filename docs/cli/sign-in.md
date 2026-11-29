# Signing in

`yt` acts as a Channel only after the user signs it in, one login per Channel. Each signed-in Channel is one Account: its key is the Channel id (`UC…`) and its label the Channel handle (`@name`). Tokens stay on the user's machine, the refresh token in the OS credential store. Never ask the user to paste a token, the client secret or a password into the conversation.

## Before the first login

`yt` signs in through the user's own Google OAuth client. Its id and secret live in `yt`'s env file, `~/.config/yt/.env`, as `YT_CLIENT_ID` and `YT_CLIENT_SECRET`. When a call fails `MISSING_ENV` naming them, ask the user to add both lines to that file themselves.

## Login

1. Run `yt auth login`. It prints `{"state":"pending","authorizationUrl":"https://accounts.google.com/...","expiresAt":"..."}`, and its last stderr line names the `next` call.
2. Ask the user to open `authorizationUrl` in a browser on the machine running `yt` (on a terminal `yt` opens it itself), pick the Channel at Google's channel picker, and allow every permission asked. One consent covers Videos, Playlists, Comments and Insights, revenue included.
3. Run the `next` call, `yt auth login`, in the same environment. It waits up to 10 minutes and prints `{"state":"signed-in","account":{"key":"UC…","label":"@name"}}`.
4. Check that `label` is the Channel the user meant. If they picked the wrong one, sign it out with `yt auth logout --account <label>` once they agree, and log in again.

What a failed login means:

| Code                      | What to do                                                                                                                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LOGIN_DENIED`            | The user declined at Google. Tell them, and log in again only if they ask.                                                                                                                                  |
| `AUTH_TIMEOUT`            | The browser never came back to `yt`. Start again at step 1; the URL must be opened on the machine running `yt`.                                                                                             |
| `AUTH_PROVIDER_INVALID`   | Google refused the sign-in, or the identity picked has no Channel: the hint says which. Start again at step 1.                                                                                              |
| `LOGIN_LISTENER_FAILED`   | `yt` could not wait for the browser, or the browser came back with a redirect that was not this login's (a forged or stale `state`, as from an old tab). Start again at step 1 and use only the newest URL. |
| `TOKEN_STORE_UNAVAILABLE` | The OS credential store cannot be reached. Ask the user whether to keep refresh tokens in the config folder instead with `AGENTCLI_TOKEN_STORE=file`.                                                       |

Logging in to a Channel already signed in replaces its sign-in, so re-authorising is safe. A Channel whose handle changed keeps working by its id, and shows the new handle after its next login.

## Which Channels are signed in

`yt auth status` reads the store without calling Google. Each entry of `accounts` is a signed-in Channel: `key` is its id, `label` its handle, and `expiresAt` when its access token expires. `yt` refreshes that token on its own, so an `expiresAt` in the past is fine. `expired: true` means the sign-in can no longer refresh: log that Channel in again.

## Naming a Channel

Every Channel command takes `--account`, the Channel handle with its `@` or the Channel id.

- A write or destructive command must name it, even with one Channel signed in.
- A read may leave it out when exactly one Channel is signed in.
- A read with several Channels signed in and no `--account` fails `ACCOUNT_REQUIRED` (exit 2), listing them as `UC… (@handle)`. Ask the user which one they mean rather than guessing.
- A handle may be typed in any case: `@Name` names the signed-in `@name`. The Channel id always works.
- A `--account` that names no signed-in Channel fails `ACCOUNT_NOT_FOUND` (exit 2), listing the signed-in Channels as `UC… (@handle)`, and in `details.accounts` as `{ key, label }`. If the Channel the user meant is among them, run the call again with its id or its handle as listed; log in only when it is not. With no Channel signed in, any call fails `AUTH_REQUIRED` instead.
- `ACCOUNT_AMBIGUOUS` means a handle names several signed-in Channels: use the Channel id.

`yt channel get` shows the Channel a call acts as: its id, handle, title, subscriber count, Video count and total views. `CHANNEL_NOT_FOUND` means YouTube no longer knows a Channel for that sign-in, as after the Channel was deleted: tell the user, and log in again if they want to pick another.

Leave `YT_TOKEN` unset. A token in it is sent instead of any stored sign-in, so it decides the Channel: `--account` then fails `ACCOUNT_WITH_TOKEN`, and every write acts on whichever Channel the token belongs to. If a call fails `ACCOUNT_WITH_TOKEN`, ask the user to remove `YT_TOKEN` from the environment and from `yt`'s env file.

## Signing in again

- `TOKEN_REJECTED` (exit 4): Google turned down the access token and `yt` stored a fresh one. Run the same call again.
- `YOUTUBE_SCOPE_MISSING` (exit 5): the sign-in lacks a permission the call needs, as when the user unticked a box at Google's consent. Tell the user, then log the Channel in again and ask them to allow every permission.
- `AUTH_REQUIRED` (exit 5): the Channel's sign-in is gone, revoked or expired. The OAuth client is in Testing, so Google expires each refresh token 7 days after its login. Tell the user, then follow the login steps above.

## Logout

`yt auth logout --account <channel>` revokes the Channel's token at Google and forgets it, leaving other Channels signed in. Run it only when the user asks, after `--dry-run` shows which Channel it signs out.
