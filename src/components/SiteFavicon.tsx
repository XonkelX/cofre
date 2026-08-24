import { useState } from "react";
import { Globe2 } from "lucide-react";

interface SiteFaviconProps {
  hostname: string;
  preferredUrl?: string | null;
  size: number;
  className: string;
}

export function SiteFavicon({ hostname, preferredUrl, size, className }: SiteFaviconProps) {
  const candidateKey = `${hostname}|${preferredUrl ?? ""}`;
  const [failure, setFailure] = useState({ key: candidateKey, index: 0 });
  const candidates = [
    preferredUrl,
    `https://${hostname}/favicon.ico`,
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`,
  ].filter((candidate, index, values): candidate is string => Boolean(candidate) && values.indexOf(candidate) === index);
  const candidateIndex = failure.key === candidateKey ? failure.index : 0;
  const candidate = candidates[candidateIndex];

  if (!candidate) return <Globe2 size={size} strokeWidth={1.8} aria-hidden="true" />;

  return (
    <img
      className={className}
      src={candidate}
      alt=""
      width={size}
      height={size}
      onError={() => setFailure({ key: candidateKey, index: candidateIndex + 1 })}
    />
  );
}
