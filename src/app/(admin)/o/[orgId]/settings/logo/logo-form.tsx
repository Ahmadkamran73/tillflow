"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { removeLogoAction, saveLogoAction } from "@/lib/logo-actions";
import { fitLogo, isLogoPng, LOGO_SOURCE_MAX_BYTES } from "@/lib/logo-image";

/** Draws the chosen picture as a small PNG. Halves it until it fits; null when it cannot be used. */
async function toLogo(file: File): Promise<File | null> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > LOGO_SOURCE_MAX_BYTES) return null;
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) return null;
  let { width, height } = fitLogo(picture.width, picture.height);
  const canvas = document.createElement("canvas");
  for (let i = 0; i < 4; i++) {
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext("2d");
    if (!pen) return null;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(picture, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (blob && isLogoPng(new Uint8Array(await blob.arrayBuffer()))) {
      return new File([blob], "logo.png", { type: "image/png" });
    }
    width = Math.max(1, Math.round(width / 2));
    height = Math.max(1, Math.round(height / 2));
  }
  return null;
}

function Submit({ label, variant }: { label: string; variant?: "outline" }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant={variant}
      aria-disabled={pending}
      onClick={(e) => pending && e.preventDefault()}
      className="h-12 self-start px-5"
    >
      {pending ? t("logo.saving") : label}
    </Button>
  );
}

export function RemoveLogoForm({ orgId }: { orgId: string }) {
  return (
    <form action={removeLogoAction}>
      <input type="hidden" name="orgId" value={orgId} />
      <Submit label={t("logo.remove")} variant="outline" />
    </form>
  );
}

export function LogoForm({ orgId }: { orgId: string }) {
  const [logo, setLogo] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  const choose = async (file: File | undefined) => {
    const turn = ++latest.current;
    setLogo(null);
    setError("");
    if (!file) return;
    const small = await toLogo(file);
    if (turn !== latest.current) return; // another picture was chosen meanwhile
    if (!small) return setError(t("logo.invalid"));
    const reader = new FileReader();
    reader.onload = () => {
      if (turn === latest.current) setLogo({ file: small, url: String(reader.result) });
    };
    reader.readAsDataURL(small);
  };

  return (
    <form
      action={async (formData) => {
        if (!logo) {
          setError((e) => e || t("logo.needed"));
          input.current?.focus();
          return;
        }
        formData.set("logo", logo.file);
        await saveLogoAction(formData);
      }}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="orgId" value={orgId} />
      <label htmlFor="logo-file" className="text-sm font-medium">
        {t("logo.choose")}
      </label>
      <p id="logo-hint" className="text-muted-foreground text-sm">
        {t("logo.hint")}
      </p>
      {/* No name: only the small PNG drawn from it is sent. */}
      <Input
        ref={input}
        id="logo-file"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-describedby="logo-hint logo-error"
        aria-invalid={error !== ""}
        onChange={(e) => void choose(e.target.files?.[0])}
        className="h-12 py-2.5"
      />
      <p id="logo-error" role="alert" className="text-destructive text-sm font-medium">
        {error}
      </p>
      <div role="status" className="empty:sr-only">
        {logo && (
          <figure className="flex flex-col gap-2">
            <figcaption className="text-sm font-medium">{t("logo.preview")}</figcaption>
            <span className="self-start rounded-lg border bg-white p-4">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local preview */}
              <img src={logo.url} alt="" className="max-h-24 max-w-56 object-contain" />
            </span>
          </figure>
        )}
      </div>
      <Submit label={t("logo.save")} />
    </form>
  );
}
