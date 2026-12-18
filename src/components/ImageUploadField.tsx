"use client";

import React, { useRef, useState } from "react";
import { ImagePlus, Trash2, RefreshCw, AlertCircle } from "lucide-react";

export interface UploadedImageValue {
  dataUri: string;
  fileName: string;
  width: number;
  height: number;
  sizeLabel: string;
}

interface ImageUploadFieldProps {
  label: string;
  helperText?: string;
  value: UploadedImageValue | null;
  onChange: (next: UploadedImageValue | null) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function processImageFile(file: File): Promise<UploadedImageValue> {
  const rawDataUri = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Invalid image file"));
    el.src = rawDataUri;
  });

  const maxDim = 1280;
  let targetW = img.naturalWidth;
  let targetH = img.naturalHeight;

  if (targetW > maxDim || targetH > maxDim) {
    const scale = Math.min(maxDim / targetW, maxDim / targetH);
    targetW = Math.round(targetW * scale);
    targetH = Math.round(targetH * scale);
  }

  let finalDataUri = rawDataUri;
  if (targetW !== img.naturalWidth || file.size > 1_500_000) {
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const outputMime =
        file.type === "image/png" && file.size <= 1_500_000
          ? "image/png"
          : "image/jpeg";
      finalDataUri = canvas.toDataURL(outputMime, 0.9);
    }
  }

  const approxBytes = Math.round((finalDataUri.length * 3) / 4);
  return {
    dataUri: finalDataUri,
    fileName: file.name,
    width: targetW,
    height: targetH,
    sizeLabel: formatBytes(approxBytes),
  };
}

export function ImageUploadField({
  label,
  helperText,
  value,
  onChange,
}: ImageUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!file.type.startsWith("image/")) {
      setError("Please select a PNG, JPG, or WebP image file.");
      return;
    }
    setError(null);
    try {
      const processed = await processImageFile(file);
      onChange(processed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process image.");
    }
  };

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-zinc-300">{label}</label>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => handleFiles(e.target.files)}
        className="hidden"
      />

      {!value ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-5 text-center transition ${
            dragging
              ? "border-amber-400 bg-amber-500/10"
              : "border-white/15 bg-zinc-950 hover:border-amber-500/50 hover:bg-zinc-900/60"
          }`}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
            <ImagePlus className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-semibold text-white">
              Tap or drop an image to upload
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              {helperText || "PNG, JPG, or WebP encoded as Base64 for Vidu API"}
            </p>
          </div>
        </button>
      ) : (
        <div className="flex items-center gap-3 rounded-xl border border-amber-500/30 bg-zinc-950 p-2.5">
          <img
            src={value.dataUri}
            alt={value.fileName}
            className="h-14 w-14 shrink-0 rounded-lg border border-white/10 object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white">
              {value.fileName}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-zinc-400">
              {value.width}&times;{value.height} &bull; {value.sizeLabel}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              title="Replace image"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300 transition hover:bg-white/10 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(null);
                if (inputRef.current) inputRef.current.value = "";
              }}
              title="Remove image"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-300 transition hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="flex items-center gap-1.5 text-[11px] text-rose-300">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
