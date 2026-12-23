import { linkHost } from "@/lib/points/request";

/** Always names the site the link really opens, so a disguised link stands out. */
export function EvidenceLink({ link, reused = false }: { link: string; reused?: boolean }) {
  const host = linkHost(link);
  return (
    <div className="text-sm">
      {host ? (
        <>
          <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 max-w-full items-center text-primary hover:underline">
            <span className="line-clamp-2 min-w-0 break-all">{link}</span>
          </a>
          <p className="break-all text-on-surface-muted">Opens <strong className="text-white">{host}</strong></p>
        </>
      ) : (
        <>
          <p className="break-all">{link}</p>
          <p className="text-danger">This link can&apos;t be opened</p>
        </>
      )}
      {reused && <p className="mt-1 font-bold text-danger">Same link used on another request</p>}
    </div>
  );
}
