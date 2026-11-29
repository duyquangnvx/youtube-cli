import { z } from "zod";

export const Privacy = z.enum(["public", "unlisted", "private"]);
type Privacy = z.infer<typeof Privacy>;

const Count = z.number().int().nonnegative();

export const PlaylistResource = z.object({
  id: z.string(),
  snippet: z.looseObject({ title: z.string(), description: z.string().default("") }),
  status: z.looseObject({ privacyStatus: Privacy }),
});
type PlaylistResource = z.infer<typeof PlaylistResource>;

export const CountedPlaylistResource = PlaylistResource.extend({
  contentDetails: z.object({ itemCount: Count }),
});
type CountedPlaylistResource = z.infer<typeof CountedPlaylistResource>;

export const Playlist = z.object({
  id: z.string().describe("The Playlist id, PL…"),
  title: z.string().describe("The Playlist's title"),
  description: z.string().describe("The Playlist's description, empty when it has none"),
  privacy: Privacy.describe("Who can see the Playlist: public, unlisted or private"),
});
export type Playlist = z.infer<typeof Playlist>;

export const CountedPlaylist = Playlist.extend({
  itemCount: Count.describe("How many Playlist items the Playlist holds"),
});
type CountedPlaylist = z.infer<typeof CountedPlaylist>;

export const playlistOf = ({ id, snippet, status }: PlaylistResource): Playlist => ({
  id,
  title: snippet.title,
  description: snippet.description,
  privacy: status.privacyStatus,
});

export const countedPlaylistOf = (resource: CountedPlaylistResource): CountedPlaylist => ({
  ...playlistOf(resource),
  itemCount: resource.contentDetails.itemCount,
});

export const PlaylistItemResource = z.object({
  id: z.string(),
  snippet: z.object({
    playlistId: z.string(),
    position: Count,
    title: z.string(),
    resourceId: z.object({ videoId: z.string() }),
  }),
});
type PlaylistItemResource = z.infer<typeof PlaylistItemResource>;

export const PlaylistItem = z.object({
  id: z.string().describe("The Playlist item id, which names this one position in the Playlist"),
  playlistId: z.string().describe("The Playlist that holds it"),
  position: Count.describe("Its place in the Playlist, counting from 0"),
  videoId: z.string().describe("The Video it holds"),
  title: z
    .string()
    .describe(
      "The Video's title, or Deleted video or Private video when the Channel cannot see it",
    ),
});
type PlaylistItem = z.infer<typeof PlaylistItem>;

export const playlistItemOf = ({ id, snippet }: PlaylistItemResource): PlaylistItem => ({
  id,
  playlistId: snippet.playlistId,
  position: snippet.position,
  videoId: snippet.resourceId.videoId,
  title: snippet.title,
});
