import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

export function AreaWarning({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="status" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs leading-relaxed text-amber-950">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <p className="font-semibold">{title}</p>
        {children}
      </div>
    </div>
  );
}
