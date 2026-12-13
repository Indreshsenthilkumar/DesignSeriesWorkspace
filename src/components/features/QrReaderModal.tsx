"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";

import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/utils";

export type QrScanResult = {
  tone: "green" | "amber" | "red";
  title: string;
  detail: string;
};

type Props = {
  open: boolean;
  submitting: boolean;
  manualToken: string;
  result: QrScanResult | null;
  onChangeManualToken: (v: string) => void;
  onClearResult: () => void;
  onClose: () => void;
  onDetected: (token: string) => Promise<void>;
};

const KEYPAD_ROWS: Array<Array<string>> = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  ["BACK", "0", "SUBMIT"],
];

/**
 * Downscales a video frame to at most `maxDim` pixels on its longest side
 * before running `jsQR` to keep mobile/desktop CPU usage minimal.
 */
function decodeQrFromVideo(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  maxDim = 640
): string | null {
  const srcWidth = video.videoWidth;
  const srcHeight = video.videoHeight;
  if (srcWidth <= 0 || srcHeight <= 0) return null;
  const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
  const targetW = Math.max(1, Math.round(srcWidth * scale));
  const targetH = Math.max(1, Math.round(srcHeight * scale));
  if (canvas.width !== targetW) canvas.width = targetW;
  if (canvas.height !== targetH) canvas.height = targetH;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, targetW, targetH);
  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  const code = jsQR(imgData.data, imgData.width, imgData.height, {
    inversionAttempts: "dontInvert",
  });
  return code?.data ?? null;
}

export function QrReaderModal({
  open,
  submitting,
  manualToken,
  result,
  onChangeManualToken,
  onClearResult,
  onClose,
  onDetected,
}: Props) {
  const [mode, setMode] = useState<"camera" | "code">("camera");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectedOnceRef = useRef(false);

  const digits = manualToken.replace(/\D/g, "").slice(0, 6);
  const activeSlot = Math.min(digits.length, 5);

  const releaseTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  // Camera lifecycle: active only when modal is open, in camera mode, and no result popup is open
  useEffect(() => {
    if (!open || mode !== "camera" || result !== null) {
      releaseTracks();
      return;
    }

    detectedOnceRef.current = false;
    let cancelled = false;
    let timerId: number | null = null;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("Camera access is unavailable on this browser. Tap USE CODE below.");
        setCameraReady(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === "function") {
          const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
          setTorchSupported(Boolean(caps?.torch));
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setCameraError(null);
        setCameraReady(true);

        if (!canvasRef.current) {
          canvasRef.current = document.createElement("canvas");
        }

        const scanFrame = () => {
          if (cancelled || detectedOnceRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            const found = decodeQrFromVideo(c, v);
            if (found) {
              detectedOnceRef.current = true;
              void onDetected(found);
              return;
            }
          }
          timerId = window.setTimeout(scanFrame, 200);
        };
        timerId = window.setTimeout(scanFrame, 260);
      } catch {
        if (!cancelled) {
          setCameraReady(false);
          setCameraError("Camera permission denied or unavailable. Tap USE CODE below.");
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      releaseTracks();
    };
  }, [open, mode, result, onDetected, releaseTracks]);

  // Keyboard support for 6-digit code screen & Escape close
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (result !== null || mode !== "code" || submitting) return;
      if (/^[0-9]$/.test(e.key)) {
        if (digits.length < 6) onChangeManualToken(digits + e.key);
      } else if (e.key === "Backspace") {
        onChangeManualToken(digits.slice(0, -1));
      } else if (e.key === "Enter" && digits.length === 6) {
        void onDetected(digits);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, mode, result, submitting, digits, onChangeManualToken, onDetected, onClose]);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }

  function handleKeypadPress(key: string) {
    if (submitting) return;
    if (key === "BACK") {
      onChangeManualToken(digits.slice(0, -1));
    } else if (key === "SUBMIT") {
      if (digits.length === 6) void onDetected(digits);
    } else if (digits.length < 6) {
      onChangeManualToken(digits + key);
    }
  }

  function handleTryAgain() {
    detectedOnceRef.current = false;
    onClearResult();
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === "camera" ? "Scan QR Code" : "Use Code"}
    >
      <div
        className={cn(
          "relative flex h-[100dvh] w-full flex-col overflow-hidden sm:h-[740px] sm:max-h-[92dvh] sm:max-w-[400px] sm:rounded-[28px] sm:shadow-2xl",
          mode === "camera"
            ? "bg-[#0b1220] text-white"
            : "bg-[var(--surface-raised)] text-[var(--text-strong)] sm:border sm:border-[var(--line-default)]"
        )}
      >
        {/* ================================================================ */}
        {/* SCREEN 1: SCAN QR CODE                                           */}
        {/* ================================================================ */}
        {mode === "camera" ? (
          <div className="relative flex flex-1 flex-col justify-between overflow-hidden bg-[#0b1220]">
            <video
              ref={videoRef}
              playsInline
              muted
              className={cn(
                "absolute inset-0 h-full w-full object-cover transition-opacity duration-200",
                cameraReady ? "opacity-100" : "opacity-0"
              )}
            />

            {/* Top Bar */}
            <div className="relative z-10 flex items-center justify-between px-4 pt-4 pb-3 bg-gradient-to-b from-black/75 via-black/35 to-transparent">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close scanner"
                  className="grid h-10 w-10 place-items-center rounded-full text-white hover:bg-white/15 transition-colors cursor-pointer"
                >
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="19" y1="12" x2="5" y2="12" />
                    <polyline points="12 19 5 12 12 5" />
                  </svg>
                </button>
                <h2 className="text-[18px] font-semibold tracking-tight text-white">
                  Scan QR Code
                </h2>
              </div>

              <button
                type="button"
                onClick={toggleTorch}
                disabled={!torchSupported}
                title={torchSupported ? (torchOn ? "Turn off flash" : "Turn on flash") : "Flash unavailable"}
                aria-label="Toggle flashlight"
                className={cn(
                  "grid h-10 w-10 place-items-center rounded-full transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                  torchOn ? "bg-[var(--accent)]/30 text-amber-300" : "text-white hover:bg-white/15"
                )}
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                </svg>
              </button>
            </div>

            {/* Center Viewfinder Bracket Area */}
            <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6">
              {cameraReady ? (
                <div className="relative h-60 w-60">
                  <div className="pointer-events-none absolute inset-0 rounded-[26px] shadow-[0_0_0_9999px_rgba(9,14,26,0.48)]" />
                  <span className="absolute top-0 left-0 h-11 w-11 rounded-tl-[22px] border-t-[4px] border-l-[4px] border-white" />
                  <span className="absolute top-0 right-0 h-11 w-11 rounded-tr-[22px] border-t-[4px] border-r-[4px] border-white" />
                  <span className="absolute bottom-0 left-0 h-11 w-11 rounded-bl-[22px] border-b-[4px] border-l-[4px] border-white" />
                  <span className="absolute bottom-0 right-0 h-11 w-11 rounded-br-[22px] border-b-[4px] border-r-[4px] border-white" />
                </div>
              ) : (
                <div className="max-w-[280px] rounded-2xl border border-white/15 bg-white/10 p-5 text-center backdrop-blur-md space-y-2.5">
                  <Icon name="qr" className="mx-auto h-9 w-9 text-[#8ab4f8]" />
                  <p className="text-[13px] leading-relaxed text-white/85">
                    {cameraError || "Starting camera scanner…"}
                  </p>
                </div>
              )}

              <div className="mt-8 inline-flex items-center gap-2 rounded-xl bg-black/65 px-4 py-2 text-[12px] font-medium text-white/95 backdrop-blur-md border border-white/10">
                <Icon name="qr" className="h-4 w-4 shrink-0 text-[#8ab4f8]" />
                <span>Position QR code within the frame to scan</span>
              </div>
            </div>

            {/* Bottom USE CODE Pill Button (Website Theme Accent) */}
            <div className="relative z-10 flex flex-col items-center justify-end px-6 pb-8 pt-4 bg-gradient-to-t from-black/80 via-black/40 to-transparent">
              <button
                type="button"
                onClick={() => {
                  setTorchOn(false);
                  setCameraReady(false);
                  onClearResult();
                  setMode("code");
                }}
                className="w-full max-w-[260px] rounded-full border border-[#8ab4f8]/70 bg-[#1a73e8]/25 px-6 py-3 text-[13px] font-bold tracking-[0.08em] text-white uppercase backdrop-blur-sm transition hover:bg-[#1a73e8]/45 active:scale-[0.99] cursor-pointer"
              >
                USE CODE
              </button>
            </div>
          </div>
        ) : (
          /* ================================================================ */
          /* SCREEN 2: USE CODE (WEBSITE THEME + 6-DIGIT KEYPAD)              */
          /* ================================================================ */
          <div className="flex flex-1 flex-col justify-between bg-[var(--surface-raised)]">
            {/* Top Bar */}
            <div className="flex items-center gap-3 px-4 pt-4 pb-2 border-b border-[var(--line-soft)]">
              <button
                type="button"
                onClick={() => {
                  onClearResult();
                  setMode("camera");
                }}
                aria-label="Back to QR scanner"
                className="grid h-10 w-10 place-items-center rounded-full text-[var(--text-strong)] hover:bg-[var(--surface-sunken)] transition-colors cursor-pointer"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
              </button>
              <h2 className="text-[18px] font-semibold tracking-tight text-[var(--text-strong)]">
                Use Code
              </h2>
            </div>

            {/* Center Prompt + 6 Digit Boxes + Continue */}
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-4">
              <div className="relative mb-5 grid h-20 w-20 place-items-center rounded-[22px] bg-[#e8f0fe] dark:bg-blue-950/50">
                <span className="absolute -top-1.5 -right-2 h-2.5 w-1 rotate-[35deg] rounded-full bg-amber-400" />
                <span className="absolute top-2 -right-3.5 h-1 w-2.5 rotate-[12deg] rounded-full bg-amber-400" />
                <svg className="h-11 w-11 text-[var(--accent)]" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2L4 5.5v5.6c0 5.1 3.4 9.9 8 10.9 4.6-1 8-5.8 8-10.9V5.5L12 2z" />
                </svg>
                <div className="absolute rounded-lg bg-[var(--surface-raised)] px-2.5 py-0.5 text-[11px] font-extrabold tracking-[0.2em] text-[var(--accent)] shadow-sm">
                  ****
                </div>
              </div>

              <h3 className="text-[22px] font-bold tracking-tight text-[var(--text-strong)]">
                Enter 6-digit code
              </h3>
              <p className="mt-1 text-center text-[13px] text-[var(--text-muted)]">
                Type the code shown on the studio check-in screen.
              </p>

              {/* 6 Individual Digit Boxes */}
              <div
                className="mt-6 grid grid-cols-6 gap-2 sm:gap-2.5 w-full max-w-[330px]"
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
                  if (pasted) {
                    e.preventDefault();
                    onChangeManualToken(pasted);
                  }
                }}
              >
                {Array.from({ length: 6 }).map((_, idx) => {
                  const ch = digits[idx] ?? "";
                  const isActive = idx === activeSlot && digits.length < 6;
                  return (
                    <div
                      key={idx}
                      className={cn(
                        "flex h-13 items-center justify-center rounded-xl border-2 text-[20px] font-bold tabular-nums transition-all select-none",
                        isActive
                          ? "border-[var(--accent)] bg-[var(--surface-raised)] ring-2 ring-[var(--accent)]/20 text-[var(--accent)]"
                          : ch
                          ? "border-[var(--accent)]/40 bg-[var(--surface-sunken)] text-[var(--text-strong)]"
                          : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-faint)]"
                      )}
                    >
                      {ch || (isActive ? <span className="h-5 w-0.5 animate-pulse bg-[var(--accent)]" /> : "")}
                    </div>
                  );
                })}
              </div>

              {/* Continue Button (Website Brand Blue) */}
              <button
                type="button"
                disabled={digits.length < 6 || submitting}
                onClick={() => void onDetected(digits)}
                className={cn(
                  "mt-6 w-full max-w-[330px] rounded-full py-3.5 text-[14px] font-semibold transition-all cursor-pointer",
                  digits.length === 6 && !submitting
                    ? "bg-[var(--accent)] text-white hover:opacity-95 shadow-sm"
                    : "bg-[var(--surface-sunken)] text-[var(--text-faint)] border border-[var(--line-default)] cursor-not-allowed"
                )}
              >
                {submitting ? "Verifying…" : "Continue"}
              </button>
            </div>

            {/* Bottom Custom Numeric Keypad */}
            <div className="border-t border-[var(--line-soft)] bg-[var(--surface-sunken)] px-4 pt-3 pb-5">
              <div className="mx-auto grid max-w-[340px] grid-cols-3 gap-2">
                {KEYPAD_ROWS.flat().map((key) => {
                  if (key === "BACK") {
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleKeypadPress("BACK")}
                        aria-label="Backspace"
                        className="flex h-12 items-center justify-center rounded-full text-[var(--text-strong)] hover:bg-black/5 dark:hover:bg-white/5 active:scale-95 transition cursor-pointer"
                      >
                        <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z" />
                          <line x1="18" y1="9" x2="12" y2="15" />
                          <line x1="12" y1="9" x2="18" y2="15" />
                        </svg>
                      </button>
                    );
                  }
                  if (key === "SUBMIT") {
                    const ready = digits.length === 6 && !submitting;
                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={!ready}
                        onClick={() => handleKeypadPress("SUBMIT")}
                        aria-label="Submit 6-digit code"
                        className={cn(
                          "flex h-12 items-center justify-center rounded-full transition active:scale-95 cursor-pointer",
                          ready
                            ? "bg-[var(--accent)] text-white hover:opacity-95 shadow-xs"
                            : "bg-[var(--surface-raised)] text-[var(--text-faint)] opacity-60 cursor-not-allowed border border-[var(--line-soft)]"
                        )}
                      >
                        <Icon name="check" className="h-5 w-5" />
                      </button>
                    );
                  }
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleKeypadPress(key)}
                      className="flex h-12 items-center justify-center rounded-full bg-[var(--surface-raised)] border border-[var(--line-soft)] text-[20px] font-medium text-[var(--text-strong)] shadow-xs hover:bg-[var(--surface-inset)] active:scale-95 transition cursor-pointer"
                    >
                      {key}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* SCREEN 3: SINGLE RESULT POPUP (SUCCESS OR SPECIFIC ISSUE)        */}
        {/* ================================================================ */}
        {result !== null ? (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-5 backdrop-blur-[2px] animate-in fade-in duration-150">
            <div className="relative w-full max-w-[330px] rounded-[28px] border border-[var(--line-default)] bg-[var(--surface-raised)] p-6 text-center shadow-2xl">
              <button
                type="button"
                onClick={result.tone === "green" ? onClose : handleTryAgain}
                aria-label="Close notification"
                className="absolute top-4 right-4 grid h-8 w-8 place-items-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-sunken)] transition-colors cursor-pointer"
              >
                <Icon name="close" className="h-4 w-4" />
              </button>

              <div className="relative mx-auto mb-4 grid h-16 w-16 place-items-center">
                {result.tone === "green" ? (
                  <>
                    <span className="absolute -top-1 -right-2 h-2.5 w-1 rotate-[35deg] rounded-full bg-amber-400" />
                    <span className="absolute top-2 -left-2.5 h-1 w-2.5 rotate-[-25deg] rounded-full bg-emerald-400" />
                    <span className="absolute -bottom-1 -right-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  </>
                ) : null}
                <div
                  className={cn(
                    "grid h-16 w-16 place-items-center rounded-full",
                    result.tone === "green"
                      ? "bg-[#e6f4ea] text-[#1e8e3e] dark:bg-emerald-950/60 dark:text-emerald-400"
                      : result.tone === "red"
                      ? "bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400"
                      : "bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400"
                  )}
                >
                  <Icon
                    name={result.tone === "green" ? "check" : result.tone === "red" ? "alert" : "clock"}
                    className="h-8 w-8"
                  />
                </div>
              </div>

              <h3 className="text-[20px] font-bold tracking-tight text-[var(--text-strong)]">
                {result.title}
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
                {result.detail}
              </p>

              <div className="mt-6 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    if (result.tone === "green") {
                      onClearResult();
                      onClose();
                    } else {
                      handleTryAgain();
                    }
                  }}
                  className="w-full rounded-full bg-[var(--accent)] py-3.5 text-[14px] font-semibold text-white hover:opacity-95 active:scale-[0.99] transition shadow-sm cursor-pointer"
                >
                  {result.tone === "green" ? "Continue" : "Try Again"}
                </button>
                {result.tone !== "green" && mode === "camera" ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClearResult();
                      setMode("code");
                    }}
                    className="w-full rounded-full py-2 text-[12.5px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    Enter 6-digit code instead
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
