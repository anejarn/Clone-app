import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, CoownerFallback, CoownerFrame } from "@/components/coowner/CoownerFrame";
import { coownerDateTime } from "@/lib/i18n/coowner";
import { listAssemblies } from "@/lib/server/syndic/assemblies";
import { coownerContext, frameOf } from "@/lib/server/syndic/context";

export const metadata: Metadata = { title: "Assemblées générales" };

/** The copropriété's assemblies (V2-5): convened, closed or cancelled (never the drafts). */
export default function Page(props: PageProps<"/copropriete/[id]/assemblees">) {
  return (
    <Suspense fallback={<CoownerFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/copropriete/[id]/assemblees">) {
  const { id } = await params;
  const c = await coownerContext(`/copropriete/${id}/assemblees`, id);
  const { t, locale } = c;
  const list = await listAssemblies(c.viewer.organizationId, id, { hideDrafts: true });
  return (
    <CoownerFrame {...frameOf(c)} active="assemblies" here={`/copropriete/${id}/assemblees`} title={t.assemblies.title} intro={t.assemblies.intro}>
      {list.length === 0 ? (
        <p className={card}>{t.assemblies.none}</p>
      ) : (
        <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="coowner-assemblies">
          {list.map((a) => (
            <li key={a.id}>
              <Link href={`/copropriete/${id}/assemblees/${a.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-surface-2">
                <span>
                  <span className="block font-semibold">
                    <bdi>{a.title}</bdi>
                  </span>
                  <span className="block text-caption text-ink-muted">
                    {t.assemblies.kind[a.kind]} · {coownerDateTime(a.scheduledAt, locale)}
                  </span>
                </span>
                <span className="text-caption font-semibold">{t.assemblies.status[a.status]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </CoownerFrame>
  );
}
