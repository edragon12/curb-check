"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ParkAtxCodeChip } from "@/components/park-atx-code";

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const DOUBLE_ZOOM = 2.5;
const BUTTON_STEP = 0.5;

type Point = { x: number; y: number };

type SnapshotViewerProps = {
  src: string | null;
  cameraName: string;
  freshnessLabel: string;
  fetchedAtLabel: string | null;
  loadingLabel?: string;
  refreshing: boolean;
  error: boolean;
  curbBadge: string;
  occupancyNote?: string | null;
  parkAtxCode: string | null;
  parkAtxLabel: string;
  showParkAtx: boolean;
  parkAtxHref: string;
  onRefresh: () => void;
  onClose: () => void;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function formatZoom(scale: number) {
  const rounded = Math.round(scale * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}×`;
}

function fitSize(stageW: number, stageH: number, natW: number, natH: number) {
  if (!stageW || !stageH || !natW || !natH) return { w: 0, h: 0 };
  const scale = Math.min(stageW / natW, stageH / natH);
  return { w: natW * scale, h: natH * scale };
}

function clampPan(pan: Point, scale: number, stageW: number, stageH: number, fitW: number, fitH: number): Point {
  const maxX = Math.max(0, (fitW * scale - stageW) / 2);
  const maxY = Math.max(0, (fitH * scale - stageH) / 2);
  return {
    x: clamp(pan.x, -maxX, maxX),
    y: clamp(pan.y, -maxY, maxY),
  };
}

export function SnapshotViewer({
  src,
  cameraName,
  freshnessLabel,
  fetchedAtLabel,
  loadingLabel = "Loading cached City of Austin snapshot…",
  refreshing,
  error,
  curbBadge,
  occupancyNote,
  parkAtxCode,
  parkAtxLabel,
  showParkAtx,
  parkAtxHref,
  onRefresh,
  onClose,
}: SnapshotViewerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [fit, setFit] = useState({ w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);
  const scaleRef = useRef(1);
  const panRef = useRef<Point>({ x: 0, y: 0 });
  const fitRef = useRef({ w: 0, h: 0 });
  const naturalRef = useRef({ w: 0, h: 0 });
  const pointersRef = useRef(new Map<number, Point>());
  const gestureRef = useRef<{
    mode: "none" | "pan" | "pinch";
    startPan: Point;
    startScale: number;
    startDist: number;
    startMid: Point;
    origin: Point;
    moved: boolean;
  }>({
    mode: "none",
    startPan: { x: 0, y: 0 },
    startScale: 1,
    startDist: 0,
    startMid: { x: 0, y: 0 },
    origin: { x: 0, y: 0 },
    moved: false,
  });
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const downOnImageRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  scaleRef.current = scale;
  panRef.current = pan;
  fitRef.current = fit;

  function stageSize() {
    const stage = stageRef.current;
    return {
      w: stage?.clientWidth ?? 0,
      h: stage?.clientHeight ?? 0,
    };
  }

  function applyView(nextScale: number, nextPan: Point) {
    const stage = stageSize();
    const clampedScale = clamp(nextScale, MIN_ZOOM, MAX_ZOOM);
    const clampedPan =
      clampedScale <= MIN_ZOOM
        ? { x: 0, y: 0 }
        : clampPan(nextPan, clampedScale, stage.w, stage.h, fitRef.current.w, fitRef.current.h);
    scaleRef.current = clampedScale;
    panRef.current = clampedPan;
    setScale(clampedScale);
    setPan(clampedPan);
  }

  function zoomAt(nextScale: number, clientX: number, clientY: number) {
    const stage = stageRef.current;
    if (!stage) {
      applyView(nextScale, panRef.current);
      return;
    }
    const rect = stage.getBoundingClientRect();
    const px = clientX - rect.left - rect.width / 2;
    const py = clientY - rect.top - rect.height / 2;
    const current = scaleRef.current;
    const ratio = clamp(nextScale, MIN_ZOOM, MAX_ZOOM) / current;
    applyView(clamp(nextScale, MIN_ZOOM, MAX_ZOOM), {
      x: px - (px - panRef.current.x) * ratio,
      y: py - (py - panRef.current.y) * ratio,
    });
  }

  function remeasure() {
    const stage = stageSize();
    const nextFit = fitSize(stage.w, stage.h, naturalRef.current.w, naturalRef.current.h);
    fitRef.current = nextFit;
    setFit(nextFit);
    applyView(scaleRef.current, panRef.current);
  }

  useEffect(() => {
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        applyView(scaleRef.current + BUTTON_STEP, panRef.current);
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        applyView(scaleRef.current - BUTTON_STEP, panRef.current);
      } else if (event.key === "0") {
        event.preventDefault();
        applyView(1, { x: 0, y: 0 });
      }
    };
    window.addEventListener("keydown", onKey);

    const stage = stageRef.current;
    const observer = stage ? new ResizeObserver(() => remeasure()) : null;
    if (stage && observer) observer.observe(stage);

    const onWheelNative = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY > 0 ? 0.9 : 1.1;
      zoomAt(scaleRef.current * factor, event.clientX, event.clientY);
    };
    stage?.addEventListener("wheel", onWheelNative, { passive: false });

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
      observer?.disconnect();
      stage?.removeEventListener("wheel", onWheelNative);
    };
    // The viewer mounts once per open; gesture helpers read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    applyView(1, { x: 0, y: 0 });
    // Reset the view when a refreshed snapshot arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  function pointerPoint(event: ReactPointerEvent<HTMLDivElement>): Point {
    return { x: event.clientX, y: event.clientY };
  }

  function midpoint(points: Point[]): Point {
    const sum = points.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), { x: 0, y: 0 });
    return { x: sum.x / points.length, y: sum.y / points.length };
  }

  function distance(a: Point, b: Point) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    downOnImageRef.current = Boolean((event.target as HTMLElement | null)?.closest("img"));
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, pointerPoint(event));
    const points = [...pointersRef.current.values()];
    if (points.length === 2) {
      gestureRef.current = {
        mode: "pinch",
        startPan: panRef.current,
        startScale: scaleRef.current,
        startDist: distance(points[0], points[1]),
        startMid: midpoint(points),
        origin: midpoint(points),
        moved: true,
      };
      setDragging(true);
      return;
    }
    gestureRef.current = {
      mode: "pan",
      startPan: panRef.current,
      startScale: scaleRef.current,
      startDist: 0,
      startMid: pointerPoint(event),
      origin: pointerPoint(event),
      moved: false,
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, pointerPoint(event));
    const points = [...pointersRef.current.values()];
    const gesture = gestureRef.current;

    if (points.length >= 2 && gesture.mode === "pinch") {
      const dist = distance(points[0], points[1]);
      const mid = midpoint(points);
      if (gesture.startDist > 0) {
        const nextScale = gesture.startScale * (dist / gesture.startDist);
        const stage = stageRef.current;
        if (!stage) return;
        const rect = stage.getBoundingClientRect();
        const px = gesture.startMid.x - rect.left - rect.width / 2;
        const py = gesture.startMid.y - rect.top - rect.height / 2;
        const ratio = clamp(nextScale, MIN_ZOOM, MAX_ZOOM) / gesture.startScale;
        applyView(nextScale, {
          x: px - (px - gesture.startPan.x) * ratio + (mid.x - gesture.startMid.x),
          y: py - (py - gesture.startPan.y) * ratio + (mid.y - gesture.startMid.y),
        });
      }
      return;
    }

    if (gesture.mode !== "pan" || points.length !== 1) return;
    const dx = event.clientX - gesture.origin.x;
    const dy = event.clientY - gesture.origin.y;
    if (Math.hypot(dx, dy) > 6) gesture.moved = true;
    if (scaleRef.current <= MIN_ZOOM || !gesture.moved) return;
    setDragging(true);
    applyView(scaleRef.current, {
      x: gesture.startPan.x + dx,
      y: gesture.startPan.y + dy,
    });
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current;
    const wasPinch = gesture.mode === "pinch";
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2 && gesture.mode === "pinch") {
      gesture.mode = "none";
    }
    if (pointersRef.current.size === 0) setDragging(false);

    if (wasPinch || gesture.moved || pointersRef.current.size > 0) {
      if (pointersRef.current.size === 0) gesture.mode = "none";
      return;
    }

    const onImage = downOnImageRef.current;
    const now = Date.now();
    const lastTap = lastTapRef.current;
    const isDouble =
      lastTap &&
      now - lastTap.time < 320 &&
      Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 28;

    if (onImage && isDouble) {
      lastTapRef.current = null;
      if (scaleRef.current > 1.05) applyView(1, { x: 0, y: 0 });
      else zoomAt(DOUBLE_ZOOM, event.clientX, event.clientY);
      gesture.mode = "none";
      return;
    }

    lastTapRef.current = { time: now, x: event.clientX, y: event.clientY };

    if (!onImage) onCloseRef.current();
    gesture.mode = "none";
  }

  return (
    <div className="snapshot-viewer" role="dialog" aria-modal="true" aria-label={`${cameraName} snapshot`} data-scale={scale.toFixed(2)}>
      <div className="snapshot-viewer-bar">
        <div className="snapshot-viewer-copy">
          <strong>{cameraName}</strong>
          <p className={`snapshot-viewer-badge${curbBadge.startsWith("Restricted") || curbBadge.startsWith("No recent") || curbBadge.startsWith("Parking rules unverified") ? " unverified" : " paid"}`}>
            {curbBadge}
          </p>
          {occupancyNote ? <p className="snapshot-viewer-meta">{occupancyNote}</p> : null}
          {showParkAtx ? (
            <ParkAtxCodeChip code={parkAtxCode} label={parkAtxLabel} tone="viewer" />
          ) : null}
          <p className="snapshot-viewer-meta">
            {freshnessLabel}
            {refreshing ? " · Refreshing…" : ""}
            {fetchedAtLabel ? (
              <>
                <br />
                {fetchedAtLabel}
              </>
            ) : null}
          </p>
        </div>
        <div className="snapshot-viewer-actions">
          {showParkAtx ? (
            <a className="snapshot-viewer-btn park" href={parkAtxHref} target="_blank" rel="noopener noreferrer">
              Open Park ATX
            </a>
          ) : null}
          <button className="snapshot-viewer-btn" type="button" onClick={onRefresh}>
            Refresh
          </button>
          <button
            ref={closeRef}
            className="snapshot-viewer-close"
            type="button"
            onClick={onClose}
            aria-label="Close snapshot viewer"
          >
            ×
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className={`snapshot-viewer-stage${scale > 1 ? " zoomed" : ""}${dragging ? " dragging" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={(event) => {
          pointersRef.current.delete(event.pointerId);
          gestureRef.current.mode = "none";
          if (pointersRef.current.size === 0) setDragging(false);
        }}
      >
        {src ? (
          // Blob URLs from the cached snapshot proxy are not compatible with next/image.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={`Cached snapshot of ${cameraName}. Capture time unavailable.`}
            draggable={false}
            onLoad={(event) => {
              naturalRef.current = {
                w: event.currentTarget.naturalWidth,
                h: event.currentTarget.naturalHeight,
              };
              remeasure();
            }}
            style={{
              width: fit.w || undefined,
              height: fit.h || undefined,
              transform: `translate(-50%, -50%) translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
            }}
          />
        ) : (
          <div className="snapshot-viewer-empty">
            {error
              ? "This camera is slow or offline. Try refresh in a moment."
              : loadingLabel}
          </div>
        )}
      </div>

      {showParkAtx ? (
        <div className="snapshot-viewer-pay">
          <a className="snapshot-viewer-btn park" href={parkAtxHref} target="_blank" rel="noopener noreferrer">
            Open Park ATX
          </a>
        </div>
      ) : null}

      <div className="snapshot-viewer-controls" role="group" aria-label="Snapshot zoom">
        <button
          className="snapshot-viewer-zoom"
          type="button"
          aria-label="Zoom out"
          onClick={() => applyView(scaleRef.current - BUTTON_STEP, panRef.current)}
        >
          −
        </button>
        <button
          className="snapshot-viewer-zoom reset"
          type="button"
          aria-label="Reset zoom to 1×"
          onClick={() => applyView(1, { x: 0, y: 0 })}
        >
          {formatZoom(scale)}
        </button>
        <button
          className="snapshot-viewer-zoom"
          type="button"
          aria-label="Zoom in"
          onClick={() => applyView(scaleRef.current + BUTTON_STEP, panRef.current)}
        >
          +
        </button>
      </div>
    </div>
  );
}
