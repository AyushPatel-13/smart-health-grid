import { ImageResponse } from "next/og";
import { BrandMark } from "@/components/brand-mark";

const SIZES = { "32": 32, "192": 192, "512": 512 } as const;

export function generateImageMetadata() {
  return Object.entries(SIZES).map(([id, s]) => ({ id, contentType: "image/png", size: { width: s, height: s } }));
}

export default async function Icon({ id }: { id: Promise<string | number> }) {
  const s = SIZES[String(await id) as keyof typeof SIZES] ?? 32;
  // Small favicons keep rounded corners; app icons are full squares the phone masks.
  return new ImageResponse(<BrandMark size={s} radius={s <= 32 ? s * 0.22 : 0} />, { width: s, height: s });
}
