# yt

A personal CLI an agent uses to manage the user's YouTube Channels.

## Language

**Channel**:
A YouTube channel the user owns or manages.
_Avoid_: account, kênh (in code and docs)

**Channel alias**:
A short name the user gives a Channel, accepted wherever a Channel id is.
_Avoid_: nickname

**Default Channel**:
The Channel a command acts on when `--channel` is left out.

**Video**:
A video uploaded, or being uploaded, to a Channel, whatever its privacy or schedule.
_Avoid_: upload (as a noun), clip

**Comment**:
A viewer's reply under a Video, including replies to other Comments.

**Scheduled Video**:
A private Video that has never been published and has a time at which YouTube will make it public.
_Avoid_: draft, premiere

**Held Comment**:
A Comment YouTube holds for review, shown to viewers only after the Channel publishes it.
_Avoid_: pending comment, spam

**Playlist**:
An ordered list of Videos on a Channel.

**Playlist item**:
One position in a Playlist, holding a Video; a Video can appear in a Playlist more than once.

**Insight**:
A metric YouTube reports about a Channel or a Video over a period, including estimated revenue once the Channel is monetised.
_Avoid_: analytics, stat
