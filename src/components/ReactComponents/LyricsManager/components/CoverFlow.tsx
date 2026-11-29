import React, { useEffect, useRef, useState } from "react";
import type { ProcessedTrack } from "../utils/getTracks";
import { IconButton } from "./IconButton";
import { PlayIcon, TrashIcon, DownloadIcon } from "./Icons";

export function spotifyImageUriToUrl(uri: string): string {
  if (uri.startsWith("spotify:image:")) {
    return `https://i.scdn.co/image/${uri.slice("spotify:image:".length)}`;
  }
  return uri;
}

export function pickCoverUrl(
  track: ProcessedTrack | null,
  preferred = ["standard", "large", "small", "xlarge"]
): string {
  if (track) {
    for (const size of preferred) {
      const art = track.coverArt.find((c) => c.size === size);
      if (art) return spotifyImageUriToUrl(art.uri);
    }
    if (track.coverArt.length > 0)
      return spotifyImageUriToUrl(track.coverArt[0].uri);
  }
  return "https://images.spikerko.org/SongPlaceholderFull.png";
}

export type CoverFlowItem = {
  uri: string;
  track: ProcessedTrack | null;
};

// All tuned together: side covers fan at ANGLE, each step spreads SPREAD and
// recedes DEPTH into a 900px perspective stage. Cover size lives in styles.css.
const SPREAD = 118;
const DEPTH = 105;
const ANGLE = 62;
const RANGE = 4; // covers kept live each side; beyond that they fade out
const DRAG_PX_PER_ITEM = SPREAD;
const SNAP_DELAY_MS = 160;

type CoverFlowProps = {
  items: CoverFlowItem[];
  currentUri: string | null;
  onPlay: (uri: string) => void;
  onDownload: (uri: string) => void;
  onDelete: (uri: string) => void;
};

export function CoverFlow({ items, currentUri, onPlay, onDownload, onDelete }: CoverFlowProps) {
  const count = items.length;
  const [pos, setPos] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startPos: number; moved: boolean } | null>(null);
  const snapTimer = useRef(0);

  const index = Math.max(0, Math.min(count - 1, Math.round(pos)));
  const focused = items[index];

  // Open centered on the playing track when it's in the list.
  useEffect(() => {
    const i = currentUri ? items.findIndex((item) => item.uri === currentUri) : -1;
    setPos(i >= 0 ? i : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A search reorders/trims the list — land on the first match.
  useEffect(() => {
    setPos((p) => Math.max(0, Math.min(count - 1, p)));
  }, [count]);

  const goTo = (i: number) =>
    setPos(Math.max(0, Math.min(count - 1, i)));

  const scheduleSnap = () => {
    window.clearTimeout(snapTimer.current);
    snapTimer.current = window.setTimeout(
      () => setPos((p) => Math.max(0, Math.min(count - 1, Math.round(p)))),
      SNAP_DELAY_MS
    );
  };

  // Wheel glides the belt; when the wheel rests it settles on the nearest cover.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta =
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
          ? event.deltaX
          : event.deltaY;
      setPos((p) => Math.max(0, Math.min(count - 1, p + delta * 0.004)));
      scheduleSnap();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // The actions row must keep its own clicks — never track a drag from it.
    if ((event.target as HTMLElement).closest(".sl-ldb-flow-actions")) return;
    dragRef.current = { startX: event.clientX, startPos: pos, moved: false };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    if (Math.abs(dx) > 4 && !drag.moved) {
      drag.moved = true;
      setDragging(true);
      // Capture only mid-drag: on a plain click, capture would retarget
      // pointerup/click to the wrap and swallow the button's click.
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (drag.moved) {
      window.clearTimeout(snapTimer.current);
      setPos(
        Math.max(
          0,
          Math.min(count - 1, drag.startPos - dx / DRAG_PX_PER_ITEM)
        )
      );
    }
  };

  const endDrag = () => {
    if (!dragRef.current) return;
    if (dragRef.current.moved) setPos(index);
    dragRef.current = null;
    setDragging(false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goTo(index - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goTo(index + 1);
    } else if (event.key === "Enter" && focused) {
      event.preventDefault();
      onPlay(focused.uri);
    }
  };

  const handleDeleteClick = () => {
    if (confirmDelete) {
      if (focused) onDelete(focused.uri);
      setConfirmDelete(false);
    } else {
      setConfirmDelete(true);
      window.setTimeout(() => setConfirmDelete(false), 3000);
    }
  };

  if (count === 0) return null;

  return (
    <div
      ref={wrapRef}
      className={`sl-ldb-flow-wrap${dragging ? " sl-ldb-flow--dragging" : ""}`}
      role="listbox"
      aria-label="Saved lyrics"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
    >
      <div className="sl-ldb-flow">
        {items.map((item, i) => {
          const o = i - pos;
          const ao = Math.abs(o);
          if (ao > RANGE + 1) return null;
          const hidden = ao > RANGE;
          const transform = `translateX(${o * SPREAD}px) translateZ(${-Math.min(ao, RANGE) * DEPTH}px) rotateY(${o === 0 ? 0 : -Math.sign(o) * ANGLE}deg)`;
          return (
            <button
              key={item.uri}
              type="button"
              className={`sl-ldb-flow-cover${ao < 0.5 ? " sl-ldb-flow-cover--center" : ""}${hidden ? " sl-ldb-flow-cover--hidden" : ""}`}
              style={{ transform, zIndex: 100 - Math.round(ao * 10), opacity: hidden ? 0 : 1 }}
              role="option"
              aria-selected={i === index}
              aria-label={item.track?.name ?? item.uri}
              tabIndex={-1}
              onClick={() => {
                if (dragRef.current?.moved) return;
                if (i === index) onPlay(item.uri);
                else goTo(i);
              }}
            >
              <img
                src={pickCoverUrl(item.track)}
                alt=""
                draggable={false}
                loading="lazy"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src =
                    "https://images.spikerko.org/SongPlaceholderFull.png";
                }}
              />
              {item.uri === currentUri && (
                <span className="sl-ldb-flow-playing" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
      <div className="sl-ldb-flow-info">
        <div className="sl-ldb-flow-info-text">
          <span className="sl-ldb-flow-title" title={focused?.track?.name ?? focused?.uri}>
            {focused?.track?.name ?? focused?.uri ?? ""}
          </span>
          <span className="sl-ldb-flow-artists" title={focused?.track ? focused.track.artists.map((a) => a.name).join(", ") : ""}>
            {focused?.track ? focused.track.artists.map((a) => a.name).join(", ") : ""}
          </span>
        </div>
        <div className="sl-ldb-flow-actions">
          <IconButton icon={<PlayIcon size={14} />} onClick={() => focused && onPlay(focused.uri)} title="Play" variant="default" />
          <IconButton icon={<DownloadIcon size={14} />} onClick={() => focused && onDownload(focused.uri)} title="Download TTML" variant="default" />
          <IconButton
            icon={<TrashIcon size={14} />}
            onClick={handleDeleteClick}
            title={confirmDelete ? "Confirm delete" : "Delete"}
            variant={confirmDelete ? "danger" : "default"}
            label={confirmDelete ? "Confirm" : undefined}
          />
        </div>
      </div>
    </div>
  );
}
