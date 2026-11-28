import { useEffect, useRef, useState } from "react";
import { Camera, Check, RotateCcw, Square, Video, X } from "lucide-react";

interface WebcamRecorderModalProps {
  onUseRecording: (file: File) => void;
  onClose: () => void;
}

export function WebcamRecorderModal({
  onUseRecording,
  onClose,
}: WebcamRecorderModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    navigator.mediaDevices
      .getUserMedia({ video: { width: 640, height: 640, facingMode: "user" }, audio: true })
      .then((stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Camera access denied. Allow webcam access in your browser.",
        );
      });

    return () => {
      active = false;
      if (timerRef.current) clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  const startRecording = () => {
    const stream = streamRef.current;
    if (!stream) return;
    chunksRef.current = [];
    setRecordedBlob(null);
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      setRecordedUrl(null);
    }

    const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")
      ? "video/webm;codecs=vp8,opus"
      : "video/webm";
    const rec = new MediaRecorder(stream, { mimeType });
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: "video/webm" });
      setRecordedBlob(blob);
      setRecordedUrl(URL.createObjectURL(blob));
    };
    recorderRef.current = rec;
    rec.start();
    setRecording(true);
    setSeconds(0);

    timerRef.current = setInterval(() => {
      setSeconds((prev) => {
        if (prev >= 9) {
          stopRecording();
          return 10;
        }
        return prev + 1;
      });
    }, 1000);
  };

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleConfirm = () => {
    if (!recordedBlob) return;
    const file = new File([recordedBlob], `driving-webcam-${Date.now()}.webm`, {
      type: "video/webm",
    });
    onUseRecording(file);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#0e0e16] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">
              Record Driving Expression (3–10s)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error ? (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200">
              {error}
            </div>
          ) : (
            <div className="relative aspect-square max-h-[340px] mx-auto overflow-hidden rounded-xl border border-white/15 bg-black">
              {recordedUrl ? (
                <video
                  src={recordedUrl}
                  controls
                  autoPlay
                  loop
                  className="h-full w-full object-cover"
                />
              ) : (
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className="h-full w-full object-cover scale-x-[-1]"
                />
              )}
              {recording && (
                <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-red-600/90 px-3 py-1 text-xs font-semibold text-white shadow">
                  <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                  REC {seconds}s / 10s
                </div>
              )}
            </div>
          )}

          <p className="text-[11px] text-white/55 text-center">
            Center your face, smile, blink, or speak a short line. FasterLivePortrait-MLX will
            transfer your exact facial expressions onto your target photo.
          </p>

          <div className="flex items-center justify-center gap-2.5">
            {!recordedUrl ? (
              !recording ? (
                <button
                  type="button"
                  disabled={Boolean(error)}
                  onClick={startRecording}
                  className="inline-flex items-center gap-2 rounded-xl bg-red-600 hover:bg-red-500 px-5 py-2.5 text-xs font-semibold text-white transition cursor-pointer disabled:opacity-40"
                >
                  <Video className="h-4 w-4" />
                  Start Recording
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-2 rounded-xl bg-white/15 hover:bg-white/25 px-5 py-2.5 text-xs font-semibold text-white transition cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop ({seconds}s)
                </button>
              )
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
                    setRecordedUrl(null);
                    setRecordedBlob(null);
                    if (videoRef.current && streamRef.current) {
                      videoRef.current.srcObject = streamRef.current;
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-medium text-white/80 hover:bg-white/10 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retake
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-emerald-600/25 cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                  Use Driving Clip
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
