# yt

`yt` manages the user's YouTube Channels through the YouTube Data and Analytics APIs. It acts as one Channel per call, named with `--account` by its handle or its id.

`yt --help` lists the commands and the output format. `yt <command> --help` gives a command's flags, examples and Error Codes. `yt --schema` gives every input and output as JSON Schema. Read them instead of guessing a flag or a field.

## Every call

- Piped, a success prints JSON on stdout. Under `2>&1` the last stderr line comes first, so keep stdout and stderr apart when you parse.
- A failure prints nothing on stdout. The last stderr line is the Error Line, `{"error":{"code","message","hint","details","retryable"}}`. Do what its `hint` says. The exit code gives its class:

  | Exit | Class              | What to do                                                                                                                                |
  | ---- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
  | 2    | usage              | Fix the call: the message names the flag or the value.                                                                                    |
  | 3    | not found          | The id or `--account` is wrong, or the object was deleted. List again.                                                                    |
  | 4    | retryable          | YouTube is rate limiting, out of quota or briefly unavailable. Wait until `details.retryAt` when it is set, then run the same call again. |
  | 5    | auth or permission | Sign the Channel in again ([sign-in.md](sign-in.md)), or tell the user which permission the message names.                                |
  | 1    | failure            | Report the message. When YouTube refused the call, `details` holds its reason.                                                            |

## Tasks

- [sign-in.md](sign-in.md): sign a Channel in, list the signed-in Channels, name one with `--account`, and sign one out.
