"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Avatar } from "@/components/ui/Avatar";
import { useAvatarMap } from "@/components/ui/AvatarContext";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";

const MAX_AVATAR_BYTES = 500 * 1024; // 500 KB strict limit

/**
 * Center-crops and resizes any browser-readable image file to a compact 320x320
 * square WebP/JPEG blob before upload so storage bandwidth stays tiny.
 */
async function resizeAvatarSquare(file: File): Promise<File> {
  if (file.type === "image/gif") return file;

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      try {
        const size = 320;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }

        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (!blob) {
              resolve(file);
              return;
            }
            resolve(new File([blob], "avatar.webp", { type: "image/webp" }));
          },
          "image/webp",
          0.86
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}

export function ProfileAvatarControl({
  userId,
  name,
  initialAvatarUrl,
}: {
  userId: string;
  name: string;
  initialAvatarUrl?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const { setUserAvatar } = useAvatarMap();
  const fileRef = useRef<HTMLInputElement>(null);

  const [avatarUrl, setAvatarUrl] = useState(initialAvatarUrl || "");
  const [busy, setBusy] = useState(false);

  const onFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = "";
    if (!rawFile) return;

    if (!rawFile.type.startsWith("image/")) {
      toast.warning("Unsupported file", "Choose a JPG, PNG, WebP, or GIF image.");
      return;
    }

    if (rawFile.size > MAX_AVATAR_BYTES) {
      toast.warning(
        "Image exceeds 500 KB limit",
        `Selected file is ${Math.round(rawFile.size / 1024)} KB. Choose an image under 500 KB.`
      );
      return;
    }

    setBusy(true);
    try {
      const processed = await resizeAvatarSquare(rawFile);
      if (processed.size > MAX_AVATAR_BYTES) {
        toast.warning("Image exceeds 500 KB limit", "Please choose a smaller image (max 500 KB).");
        return;
      }

      const fd = new FormData();
      fd.append("file", processed);

      const res = await fetch("/api/profile/avatar", { method: "POST", body: fd });
      const payload = await res.json();
      if (!payload.ok) {
        toast.error("Upload failed", payload.error || "Could not update profile picture.");
        return;
      }

      const nextUrl = payload.data.avatarUrl as string;
      setAvatarUrl(nextUrl);
      setUserAvatar(userId, nextUrl);
      toast.success("Profile photo updated");
      router.refresh();
    } catch {
      toast.error("Network problem", "Failed to upload profile photo.");
    } finally {
      setBusy(false);
    }
  };

  const removePhoto = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/profile/avatar", { method: "DELETE" });
      const payload = await res.json();
      if (!payload.ok) {
        toast.error("Could not remove", payload.error);
        return;
      }
      setAvatarUrl("");
      setUserAvatar(userId, "");
      toast.success("Profile photo removed", "Reverted to your default initials avatar.");
      router.refresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="inline-flex flex-col items-center gap-1.5 shrink-0">
      <div className="relative">
        <button
          type="button"
          onClick={() => !busy && fileRef.current?.click()}
          disabled={busy}
          title={avatarUrl ? "Change profile picture (max 500 KB)" : "Upload profile picture (max 500 KB)"}
          aria-label={avatarUrl ? "Change profile picture" : "Upload profile picture"}
          className="group relative rounded-full cursor-pointer touch-manipulation focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-blue)]"
        >
          <Avatar name={name} seed={userId} src={avatarUrl} size={64} ring />
          <span
            className="absolute inset-0 grid place-items-center rounded-full bg-black/45 opacity-0 transition-opacity group-hover:opacity-100"
            aria-hidden
          >
            <Icon
              name={busy ? "spinner" : "upload"}
              className={busy ? "h-5 w-5 animate-spin text-white" : "h-5 w-5 text-white"}
            />
          </span>
        </button>

        {/* Visible touch-friendly upload badge on both desktop & mobile */}
        <button
          type="button"
          onClick={() => !busy && fileRef.current?.click()}
          disabled={busy}
          aria-label="Upload profile photo"
          className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--color-brand-blue)] shadow-xs transition-transform active:scale-95 hover:scale-105 cursor-pointer touch-manipulation"
          title="Upload profile photo (max 500 KB)"
        >
          <Icon name={busy ? "spinner" : "upload"} className={busy ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
        </button>
      </div>

      {/* Clear tap target for mobile & desktop users + max size hint */}
      <div className="flex items-center gap-1.5 text-[10.5px] leading-none">
        <button
          type="button"
          onClick={() => !busy && fileRef.current?.click()}
          disabled={busy}
          className="font-semibold text-[var(--color-brand-blue)] hover:underline cursor-pointer touch-manipulation py-0.5"
        >
          {busy ? "Uploading…" : avatarUrl ? "Change" : "Add photo"}
        </button>
        {avatarUrl && !busy ? (
          <>
            <span className="text-[var(--text-faint)]">·</span>
            <button
              type="button"
              onClick={removePhoto}
              className="font-semibold text-[var(--color-brand-red)] hover:underline cursor-pointer touch-manipulation py-0.5"
            >
              Remove
            </button>
          </>
        ) : null}
      </div>
      <span className="text-[9.5px] text-[var(--text-faint)] leading-none">Max 500 KB</span>

      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={onFileSelected}
        className="sr-only"
      />
    </div>
  );
}
