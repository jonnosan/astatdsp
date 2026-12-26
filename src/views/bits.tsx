import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { BugReport as KitBug } from "../../kit/src/view/Links.js";
import { tabSlug, type Model, type Tab } from "../model.js";
import { TRIALS, labelOf, type TrialId } from "../tried.js";

/** The label on a part not yet tried on a unit through this page, with how it was tried as its tooltip. */
export function Untested({ id, risk }: { id: TrialId; risk?: boolean }) {
  const l = labelOf(id);
  return l ? <span class="untested" title={TRIALS[id]?.how}>{l}{risk ? ", at your own risk" : ""}</span> : null;
}
export const Out = ({ href, children }: { href: string; children: ComponentChildren }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
export function Go({ m, to, children, id }: { m: Model; to: Tab; children: ComponentChildren; id?: string }) {
  return <a href={`#${tabSlug(to)}`} id={id} onClick={(e) => (e.preventDefault(), m.go(to))}>{children}</a>;
}
export const BugReport = ({ m, children }: { m: Model; children?: ComponentChildren }) => <KitBug about={() => m.report()}>{children ?? "Report a bug"}</KitBug>;

/** A file the page made, offered for saving: nothing leaves the browser. */
export function Save({ data, name, children, id }: { data: Uint8Array | null; name: string; children: ComponentChildren; id?: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!data) return setUrl("");
    const u = URL.createObjectURL(new Blob([data as unknown as BlobPart], { type: "application/octet-stream" }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [data]);
  return url ? <a class="btn" href={url} download={name} id={id}>{children}</a> : null;
}
export const short = (sha: string) => `${sha.slice(0, 16)}…`;
