import { redirect } from "next/navigation";
import { requireMerchantRole, BusinessAccessError } from "@/lib/authz/business-access";
import { prisma } from "@/lib/db";
import { TEAM_TABS, SectionTabs } from "@/components/section-tabs";
import { Badge, Card, EmptyState, stateLabel } from "@/components/ui";
import { InviteForm } from "./invite-form";
import {
  reactivateAgentAction,
  removeAgentAction,
  revokeInviteAction,
  suspendAgentAction,
} from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Staff" };

export default async function AgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ branch?: string | string[] }>;
}) {
  const { branch } = await searchParams;
  const defaultBranchId = Array.isArray(branch) ? branch[0] : branch;
  const session = await requireMerchantRole().catch((err) => {
    if (err instanceof BusinessAccessError) return null;
    throw err;
  });
  if (!session) redirect("/dashboard");

  const [branches, agents, invites] = await Promise.all([
    prisma.merchant.findMany({
      where: { businessId: session.businessId, status: { not: "CLOSED" } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.businessMembership.findMany({
      where: { businessId: session.businessId, role: "BRANCH_AGENT", status: { not: "REVOKED" } },
      include: {
        user: { select: { name: true, email: true } },
        branchAssignments: {
          where: { active: true },
          include: { branch: { select: { name: true } } },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.branchAgentInvitation.findMany({
      where: { businessId: session.businessId, status: "PENDING" },
      include: { branch: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-ink-900">Team</h1>
      <SectionTabs label="Team" tabs={TEAM_TABS} />

      <div id="invite" className="scroll-mt-24">
        <Card title="Invite staff">
          <p className="mb-4 text-sm text-ink-500">
            Staff only see the branch you choose. They can&apos;t see your money or settings.
          </p>
          <InviteForm branches={branches} defaultBranchId={defaultBranchId} />
        </Card>
      </div>

      <Card title="Staff">
        {agents.length === 0 ? (
          <EmptyState title="No staff yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-sm text-ink-500">
                  <th className="py-2 pr-4 font-semibold">Name</th>
                  <th className="py-2 pr-4 font-semibold">Branch</th>
                  <th className="py-2 pr-4 font-semibold">Status</th>
                  <th className="py-2 font-semibold"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-900/5">
                {agents.map((a) => (
                  <tr key={a.id} className="hover:bg-brand-50/40">
                    <td className="py-3 pr-4">
                      <p className="font-medium text-ink-900">{a.user.name}</p>
                      <p className="text-xs text-ink-500">{a.user.email}</p>
                    </td>
                    <td className="py-3 pr-4 text-ink-700">
                      {a.branchAssignments[0]?.branch.name ?? "—"}
                    </td>
                    <td className="py-3 pr-4">
                      <Badge tone={a.status === "ACTIVE" ? "success" : "warning"}>
                        {stateLabel(a.status)}
                      </Badge>
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-2">
                        {a.status === "ACTIVE" ? (
                          <form action={suspendAgentAction}>
                            <input type="hidden" name="membershipId" value={a.id} />
                            <button className="rounded-lg border border-ink-900/15 px-2.5 py-1 text-xs font-semibold text-ink-700 hover:bg-ink-900/5">
                              Suspend
                            </button>
                          </form>
                        ) : (
                          <form action={reactivateAgentAction}>
                            <input type="hidden" name="membershipId" value={a.id} />
                            <button className="rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-700">
                              Reactivate
                            </button>
                          </form>
                        )}
                        <form action={removeAgentAction}>
                          <input type="hidden" name="membershipId" value={a.id} />
                          <button className="rounded-lg border border-red-300 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50">
                            Remove
                          </button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {invites.length > 0 ? (
        <Card title="Invited">
          <ul className="divide-y divide-ink-900/5 text-sm">
            {invites.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2">
                <span className="min-w-0 break-words">
                  <span className="font-medium text-ink-900">{inv.email}</span>{" "}
                  <span className="text-ink-500">→ {inv.branch.name}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-xs text-ink-500">
                    expires {inv.expiresAt.toLocaleDateString("en-NG", { dateStyle: "medium" })}
                  </span>
                  <form action={revokeInviteAction}>
                    <input type="hidden" name="invitationId" value={inv.id} />
                    <button className="rounded-lg border border-ink-900/15 px-2.5 py-1 text-xs font-semibold text-ink-700 hover:bg-ink-900/5">
                      Cancel
                    </button>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
