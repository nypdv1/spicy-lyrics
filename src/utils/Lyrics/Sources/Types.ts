export type TrackLyricsInfo = {
  uri: string;
  id: string;
  durationMs: number;
  title: string;
  artist: string;
  album: string;
};

export type TimedLine = {
  text: string;
  startTimeMs: number;
  endTimeMs?: number;
};

export type TimedWord = {
  text: string;
  startTimeMs: number;
  endTimeMs: number;
  isPartOfWord: boolean;
};

export type TimedWordLine = {
  startTimeMs: number;
  endTimeMs: number;
  words: TimedWord[];
};

export type ExternalLyricsResult = {
  lyrics: any;
  status: number;
  /** The client check's verdict on the /query response, when one was issued. */
  clientValidationState?: number;
  /** Transport timing for the lyrics query, for Load Stats. */
  queryStats?: import("../../API/Query.ts").QueryStats;
  /** How long the client check held the query, and how much of that was on the user. */
  checkMs?: number;
  checkHeldMs?: number;
};

export type SpicyLyricsCreditSource = {
  SongWriters?: string[];
};
