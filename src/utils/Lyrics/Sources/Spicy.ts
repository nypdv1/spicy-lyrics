import Platform from "../../../components/Global/Platform.ts";
import { SpotifyPlayer } from "../../../components/Global/SpotifyPlayer.ts";
import { Query } from "../../API/Query.ts";
import { SLObjPack } from "../../objpack.ts";
import { resolveLyricsSourceLabel } from "../LyricsSourcePreferences.ts";
import { tryGetSongWriters } from "./Shared.ts";
import type { ExternalLyricsResult } from "./Types.ts";
import Logger from "../../Logger.ts";
import {
  IsClientCheckEnabled,
  NoteClientCheckCleared,
  NoteClientCheckDenied,
  WaitForClientCheck,
} from "../../ClientCheck/index.ts";

const spicyLyricsPacker = new SLObjPack();
const spicyLogger = new Logger("Spicy Provider");

export async function fetchSpicyLyricsRaw(trackId: string): Promise<ExternalLyricsResult | null> {
  try {
    const queryLyrics = async (token: string) => {
      // The check gates the community tier: without a valid pass the backend
      // withholds "spl" lyrics and answers with the downgraded copy instead.
      // Waiting here (up to silentWaitMs) lets a user's first fetch after the
      // gate turned on still arrive validated. A track no longer playing counts
      // as stale so the check card never stays up for a background pass.
      const checkHeaders = await WaitForClientCheck(() => SpotifyPlayer.GetId() !== trackId);
      const queries = await Query(
        [
          {
            operation: "lyrics",
            variables: {
              id: trackId,
              auth: "SpicyLyrics-WebAuth",
            },
          },
        ],
        {
          "SpicyLyrics-WebAuth": `Bearer ${token}`,
          ...checkHeaders,
        },
        // This user-initiated fetch is the breaker's health probe while the API
        // is paused. Query still limits it to one probe at a time.
        { probe: true }
      );
      const result = queries.get("0");
      if (result) {
        const uri = `spotify:track:${trackId}`;
        if (IsClientCheckEnabled() && result.clientValidationState === 0) {
          NoteClientCheckDenied(uri, checkHeaders);
        } else {
          NoteClientCheckCleared(uri);
        }
      }
      return result;
    };

    const token = await Platform.GetSpotifyAccessToken();
    let lyricsQuery = await queryLyrics(token);

    // A token can be rejected before Spotify updates its local authorization
    // state. Retire it and retry once with a fresh token.
    if (lyricsQuery?.httpStatus === 401) {
      Platform.InvalidateSpotifyAccessToken(token);
      const retryToken = await Platform.GetSpotifyAccessToken();
      if (retryToken !== token) lyricsQuery = await queryLyrics(retryToken);
    }

    if (lyricsQuery?.httpStatus === 503) return { lyrics: null, status: 503 };

    if (!lyricsQuery || lyricsQuery.httpStatus !== 200) {
      spicyLogger.debug("raw query failed", { trackId, httpStatus: lyricsQuery?.httpStatus });
      return null;
    }

    const lyrics = Array.isArray(lyricsQuery.data)
      ? spicyLyricsPacker.unpack(lyricsQuery.data)
      : lyricsQuery.data;
    if (!lyrics) {
      spicyLogger.debug("raw query empty", { trackId });
      return null;
    }
    spicyLogger.debug("raw payload", { trackId, source: (lyrics as any).source, type: (lyrics as any).Type });

    return {
      lyrics: {
        ...(lyrics as Record<string, any>),
        fetchProvider: "spicy",
        sourceDisplayName: resolveLyricsSourceLabel(
          (lyrics as Record<string, any>).source,
          (lyrics as Record<string, any>).sourceDisplayName,
          "spicy"
        ),
      },
      status: 200,
      clientValidationState: lyricsQuery.clientValidationState,
    };
  } catch (error) {
    console.error("Failed to fetch lyrics from Spicy Lyrics provider:", error);
    return null;
  }
}

export async function fetchSpicyLyrics(
  rawPromise: Promise<ExternalLyricsResult | null>
): Promise<ExternalLyricsResult | null> {
  const raw = await rawPromise;
  if (!raw) return null;
  if (raw.status === 503) return raw;
  // Community-only: source must be "spl"
  if (raw.lyrics?.source !== "spl") {
    spicyLogger.debug("discarded non-community payload", { source: raw.lyrics?.source });
    return null;
  }
  return raw;
}

export async function fetchAppleMusicLyrics(
  rawPromise: Promise<ExternalLyricsResult | null>
): Promise<ExternalLyricsResult | null> {
  const raw = await rawPromise;
  if (!raw) return null;
  if (raw.status === 503) return raw;
  // Apple Music only: source must be "aml"
  if (raw.lyrics?.source !== "aml") return null;
  return raw;
}

export async function fetchSpicySongWriters(
  rawPromise: Promise<ExternalLyricsResult | null>
): Promise<string[] | null> {
  const spicyResult = await rawPromise;
  return tryGetSongWriters(spicyResult?.lyrics);
}
