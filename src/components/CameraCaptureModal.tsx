import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Video, Square, SwitchCamera, RotateCcw, Check, X } from 'lucide-react';
import type { BlobRecord } from '@shiguang/core';
import { sha256Hex } from '../utils/crypto';
import {
  blobToDataUrl,
  buildCameraErrorMessage,
  formatCaptureFilename,
  pickSupportedVideoMime,
} from '../utils/mediaCapture';

interface CameraCaptureModalProps {
  open: boolean;
  initialMode: 'photo' | 'video';
  onClose: () => void;
  onCapture: (record: BlobRecord, kind: 'image' | 'video') => void;
}

export function CameraCaptureModal({
  open,
  initialMode,
  onClose,
  onCapture,
}: CameraCaptureModalProps) {
  const [mode, setMode] = useState<'photo' | 'video'>(initialMode);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [streamReady, setStreamReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [flashing, setFlashing] = useState(false);
  const [preview, setPreview] = useState<{
    kind: 'image' | 'video';
    blob: Blob;
    url: string;
    mime: string;
    filename: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const previewUrlRef = useRef<string | null>(null);

  const stopStream = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore stop errors on teardown
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamReady(false);
    setRecording(false);
  }, []);

  const clearPreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreview(null);
  }, []);

  const startStream = useCallback(
    async (targetMode: 'photo' | 'video', targetFacing: 'environment' | 'user') => {
      stopStream();
      setErrorMsg(null);
      setLoading(true);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setLoading(false);
        setErrorMsg('当前浏览器不支持摄像头访问；本地图片或视频请通过“文件”上传。');
        return;
      }

      try {
        let stream: MediaStream;
        const videoConstraints: MediaTrackConstraints = {
          facingMode: { ideal: targetFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        };

        if (targetMode === 'video') {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: videoConstraints,
              audio: true,
            });
          } catch {
            // Gracefully fall back to video-only if microphone permission is unavailable
            stream = await navigator.mediaDevices.getUserMedia({
              video: videoConstraints,
              audio: false,
            });
          }
        } else {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setStreamReady(true);
      } catch (err) {
        setErrorMsg(buildCameraErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      clearPreview();
      setErrorMsg(null);
      return;
    }
    setMode(initialMode);
  }, [open, initialMode, stopStream, clearPreview]);

  useEffect(() => {
    if (!open || preview) return;
    void startStream(mode, facing);
    return () => {
      stopStream();
    };
  }, [open, mode, facing, preview, startStream, stopStream]);

  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0);
      return;
    }
    const timer = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleTakePhoto = () => {
    const video = videoRef.current;
    if (!video || !streamReady || video.videoWidth === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    setFlashing(true);
    window.setTimeout(() => setFlashing(false), 180);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        clearPreview();
        const url = URL.createObjectURL(blob);
        previewUrlRef.current = url;
        stopStream();
        setPreview({
          kind: 'image',
          blob,
          url,
          mime: 'image/jpeg',
          filename: formatCaptureFilename('photo', 'jpg'),
        });
      },
      'image/jpeg',
      0.92
    );
  };

  const handleStartVideo = () => {
    const stream = streamRef.current;
    if (!stream || !streamReady) return;
    if (typeof MediaRecorder === 'undefined') {
      setErrorMsg('当前浏览器不支持实时拍视频；本地视频请通过“文件”上传。');
      return;
    }

    const mimeType = pickSupportedVideoMime((m) => MediaRecorder.isTypeSupported(m));
    chunksRef.current = [];
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      const actualMime = recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunksRef.current, { type: actualMime });
      const ext = actualMime.includes('mp4') ? 'mp4' : 'webm';
      clearPreview();
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setRecording(false);
      setPreview({
        kind: 'video',
        blob,
        url,
        mime: actualMime,
        filename: formatCaptureFilename('video', ext),
      });
    };

    recorderRef.current = recorder;
    recorder.start(200);
    setRecording(true);
  };

  const handleStopVideo = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleConfirm = async () => {
    if (!preview || saving) return;
    setSaving(true);
    try {
      const buf = await preview.blob.arrayBuffer();
      const digest = await sha256Hex(buf);
      const data_url = await blobToDataUrl(preview.blob);
      const record: BlobRecord = {
        blob_id: `blob:sha256:${digest}`,
        mime_type: preview.mime,
        size_bytes: preview.blob.size,
        filename: preview.filename,
        data_url,
        local_state: 'present',
        created_at: new Date().toISOString(),
      };
      onCapture(record, preview.kind);
      clearPreview();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const formatTimer = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'photo' ? '实时拍照' : '实时拍视频'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-line bg-surface shadow-2xl overflow-hidden">
        {/* Clean modal header with Photo/Video mode switch */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <div className="inline-flex items-center gap-1 rounded-lg bg-surface-muted p-0.5">
            <button
              type="button"
              disabled={recording}
              onClick={() => {
                clearPreview();
                setMode('photo');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                mode === 'photo'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>拍照</span>
            </button>
            <button
              type="button"
              disabled={recording}
              onClick={() => {
                clearPreview();
                setMode('video');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                mode === 'video'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              <Video className="w-3.5 h-3.5" aria-hidden="true" />
              <span>拍视频</span>
            </button>
          </div>

          <button
            type="button"
            aria-label="关闭拍摄窗口"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Camera viewfinder or captured preview */}
        <div className="relative aspect-[16/10] bg-neutral-950 flex items-center justify-center overflow-hidden">
          {preview ? (
            preview.kind === 'image' ? (
              <img
                src={preview.url}
                alt="拍摄预览"
                className="w-full h-full object-contain"
              />
            ) : (
              <video
                src={preview.url}
                controls
                playsInline
                className="w-full h-full object-contain bg-black"
              />
            )
          ) : errorMsg ? (
            <div className="px-6 text-center max-w-sm">
              <p className="text-sm text-neutral-200 leading-relaxed mb-4">{errorMsg}</p>
              <div className="flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void startStream(mode, facing)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/25 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>重试</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3.5 py-2 text-xs font-medium text-neutral-200 hover:bg-white/20 transition-colors"
                >
                  <span>关闭</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`w-full h-full object-cover ${facing === 'user' ? 'scale-x-[-1]' : ''}`}
              />
              {loading && (
                <div className="absolute inset-0 flex items-center justify-center bg-neutral-950/70">
                  <span className="text-xs text-neutral-300">正在打开摄像头…</span>
                </div>
              )}
              {flashing && (
                <div className="absolute inset-0 bg-white/80 pointer-events-none" />
              )}
              {recording && (
                <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white tabular-nums">
                  <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                  <span>{formatTimer(recordSeconds)}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom action bar */}
        <div className="flex items-center justify-between px-4 py-3.5 bg-surface">
          {preview ? (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={clearPreview}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{preview.kind === 'image' ? '重拍' : '重录'}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirm()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover disabled:opacity-50 transition-colors"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{saving ? '添加中…' : `使用${preview.kind === 'image' ? '照片' : '视频'}`}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={recording || loading}
                aria-label="切换前后摄像头"
                onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-secondary hover:bg-surface-muted hover:text-ink disabled:opacity-35 transition-colors"
              >
                <SwitchCamera className="w-4 h-4" />
              </button>

              {mode === 'photo' ? (
                <button
                  type="button"
                  disabled={!streamReady}
                  onClick={handleTakePhoto}
                  aria-label="拍摄照片"
                  className="inline-flex h-12 w-12 items-center justify-center rounded-full border-2 border-accent bg-accent/10 hover:bg-accent/20 disabled:opacity-35 transition-colors"
                >
                  <span className="h-8 w-8 rounded-full bg-accent" />
                </button>
              ) : recording ? (
                <button
                  type="button"
                  onClick={handleStopVideo}
                  aria-label="停止拍视频"
                  className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-red-600 text-white hover:bg-red-700 transition-colors"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!streamReady}
                  onClick={handleStartVideo}
                  aria-label="开始拍视频"
                  className="inline-flex h-12 w-12 items-center justify-center rounded-full border-2 border-red-500/80 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-35 transition-colors"
                >
                  <span className="h-7 w-7 rounded-full bg-red-500" />
                </button>
              )}

              <span className="h-9 w-9" aria-hidden="true" />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
