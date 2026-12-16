import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { canAccessBranch, getBusinessSession } from "@/lib/authz/business-access";
import { Badge, Card, stateTone } from "@/components/ui";
import { toggleAutomationAction } from "../actions";
import { ReplyForm } from "./reply-form";
import { AutoRefresh } from "../auto-refresh";

export const dynamic = "force-dynamic";
export const metadata = { title: "Conversation" };

/** WhatsApp-style delivery indicator for an outbound message. */
function statusIndicator(status: string): { text: string; className: string } {
  switch (status) {
    case "READ":
      return { text: "✓✓ read", className: "text-sky-600" };
    case "DELIVERED":
      return { text: "✓✓ delivered", className: "text-ink-500" };
    case "SENT":
      return { text: "✓ sent", className: "text-ink-500" };
    case "FAILED":
      return { text: "⚠ failed", className: "text-red-600 font-semibold" };
    case "QUEUED":
      return { text: "· sending…", className: "text-ink-400" };
    default:
      return { text: status.toLowerCase(), className: "text-ink-500" };
  }
}

export default async function ConversationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getBusinessSession();
  if (!session) redirect("/dashboard");
  const { id } = await params;

  const conversation = await prisma.conversation.findUnique({
    where: { id },
    include: {
      customer: true,
      messages: { orderBy: { createdAt: "asc" }, take: 200 },
      orders: { orderBy: { createdAt: "desc" }, take: 5 },
    },
  });
  if (!conversation) notFound();
  if (!(await canAccessBranch(session, conversation.merchantId))) notFound();

  // Opening the chat marks it read (powers the inbox unread indicator).
  await prisma.conversation
    .update({ where: { id }, data: { lastReadAt: new Date() } })
    .catch(() => {});

  // WhatsApp only allows free-form messages within 24h of the customer's last
  // inbound. Outside that window a merchant reply is accepted by the API but
  // Meta fails delivery — so warn the merchant before they type into a void.
  const windowOpen = conversation.lastInboundAt
    ? Date.now() - conversation.lastInboundAt.getTime() < 24 * 60 * 60 * 1000
    : false;

  return (
    <div className="space-y-6">
      <AutoRefresh intervalMs={5000} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/dashboard/conversations"
            className="text-sm font-medium text-ink-500 hover:text-brand-700"
          >
            ← Conversations
          </Link>
          <h1 className="break-words text-2xl font-bold tracking-tight text-ink-900">
            {conversation.customer.name ?? conversation.customer.phoneNumber}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={conversation.automationMode === "HUMAN" ? "info" : "neutral"}>
            {conversation.automationMode === "HUMAN" ? "Human mode" : "Bot mode"}
          </Badge>
          <Badge tone={stateTone(conversation.state)}>{conversation.state}</Badge>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Transcript">
            {conversation.messages.length === 0 ? (
              <p className="text-sm text-ink-500">No messages yet.</p>
            ) : (
              <ul className="space-y-3">
                {conversation.messages.map((message) => (
                  <li
                    key={message.id}
                    className={`flex ${message.direction === "OUTBOUND" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] whitespace-pre-line break-words [overflow-wrap:anywhere] rounded-2xl px-4 py-2.5 text-sm ${
                        message.direction === "OUTBOUND"
                          ? "rounded-tr-sm bg-brand-50 text-ink-900 ring-1 ring-brand-200"
                          : "rounded-tl-sm bg-ink-900/5 text-ink-900"
                      }`}
                    >
                      {message.textBody ?? `[${message.type.toLowerCase()}]`}
                      <p className="mt-1 flex items-center justify-end gap-1 text-[10px] text-ink-500">
                        <span>
                          {message.createdAt.toLocaleTimeString("en-NG", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {message.direction === "OUTBOUND"
                          ? (() => {
                              const s = statusIndicator(message.status);
                              return <span className={s.className}>· {s.text}</span>;
                            })()
                          : null}
                      </p>
                      {message.status === "FAILED"
                        ? (() => {
                            const reason = (
                              message.payload as { error?: string } | null
                            )?.error;
                            return reason ? (
                              <p className="mt-1 text-[10px] text-red-600">
                                {reason}
                              </p>
                            ) : null;
                          })()
                        : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-6 border-t border-ink-900/10 pt-4">
              {!windowOpen ? (
                <p className="mb-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 ring-1 ring-amber-200">
                  The 24-hour reply window is closed — the customer hasn&apos;t
                  messaged recently, so WhatsApp won&apos;t deliver a typed reply
                  until they message again. Your message is still saved here.
                </p>
              ) : null}
              <ReplyForm conversationId={conversation.id} />
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Automation">
            <p className="text-sm text-ink-500">
              {conversation.automationMode === "HUMAN"
                ? "You're handling this chat. The assistant stays silent until you resume automation."
                : "The assistant is handling this chat. Take over to reply personally."}
            </p>
            <form action={toggleAutomationAction} className="mt-3">
              <input
                type="hidden"
                name="conversationId"
                value={conversation.id}
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                {conversation.automationMode === "HUMAN"
                  ? "Resume automation"
                  : "Take over chat"}
              </button>
            </form>
            {conversation.pendingQuestion ? (
              <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 ring-1 ring-amber-200">
                Pending question to customer: {conversation.pendingQuestion}
              </p>
            ) : null}
          </Card>

          <Card title="Related orders">
            {conversation.orders.length === 0 ? (
              <p className="text-sm text-ink-500">No orders yet.</p>
            ) : (
              <ul className="space-y-2">
                {conversation.orders.map((order) => (
                  <li key={order.id} className="flex items-center justify-between gap-2">
                    <Link
                      href={`/dashboard/orders/${order.id}`}
                      className="font-mono text-sm font-semibold text-brand-700 hover:underline"
                    >
                      {order.reference}
                    </Link>
                    <Badge tone={stateTone(order.state)}>{order.state}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
