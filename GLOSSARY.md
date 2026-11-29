# yt

A personal CLI an agent uses to manage the user's YouTube Channels.

## Language

**Channel**:
A YouTube channel the user owns or manages; each one signed in is one agentcli Account.
_Avoid_: account (alone), kênh (in code and docs)

**Account**:
An agentcli Account: one signed-in grant `yt` keeps, keyed by Channel id and labelled with the Channel handle.
_Avoid_: profile

**Google Account**:
The personal Google login that owns the OAuth client and every Brand Account the user signs in to.
_Avoid_: account (alone)

**Brand Account**:
A Google identity under the Google Account that holds one Channel and is chosen at Google's channel picker.
_Avoid_: account (alone), sub-account

**Channel handle**:
The unique `@name` YouTube gives a Channel, which the user may rename.
_Avoid_: alias, username

**Video**:
A video uploaded, or being uploaded, to a Channel, whatever its privacy or schedule.
_Avoid_: upload (as a noun), clip

**Comment**:
A viewer's reply under a Video, including replies to other Comments.

**Scheduled Video**:
A private Video that has never been published and has a time at which YouTube will make it public.
_Avoid_: draft, premiere

**Held Comment**:
A Comment YouTube holds for review, whether as possibly inappropriate or as likely spam, shown to viewers only after the Channel publishes it.
_Avoid_: pending comment, spam

**Playlist**:
An ordered list of Videos on a Channel.

**Playlist item**:
One position in a Playlist, holding a Video; a Video can appear in a Playlist more than once.

**Insight**:
A metric YouTube reports about a Channel or a Video over a period, including estimated revenue once the Channel is monetised.
_Avoid_: analytics, stat
