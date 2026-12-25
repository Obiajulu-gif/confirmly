import { redirect } from "next/navigation";
import { getBranchContext } from "@/lib/business/scope";
import { isDistancePricingEnabled } from "@/lib/orders/distance-delivery";
import { prisma } from "@/lib/db";
import { PRODUCT_TABS, SectionTabs } from "@/components/section-tabs";
import { Badge, Card, EmptyState } from "@/components/ui";
import { toggleZoneActiveAction, updateZoneFeeAction } from "../products/actions";
import { DistanceDeliveryForm } from "../products/distance-delivery-form";
import { ZoneForm } from "../products/product-forms";
import { StoreLocationForm } from "./store-location-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Delivery" };

export default async function DeliveryPage() {
  const ctx = await getBranchContext();
  if (!ctx) redirect("/dashboard");

  const [merchant, zones] = await Promise.all([
    prisma.merchant.findUnique({
      where: { id: ctx.branchId },
      select: {
        storeLatitude: true,
        storeLongitude: true,
        address: true,
        phoneNumber: true,
        deliveryBaseFeeKobo: true,
        deliveryPerKmKobo: true,
        deliveryMaxKm: true,
      },
    }),
    prisma.deliveryZone.findMany({
      where: { merchantId: ctx.branchId },
      orderBy: [{ active: "desc" }, { feeKobo: "asc" }],
    }),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-ink-900">Products</h1>
      <SectionTabs label="Products" tabs={PRODUCT_TABS} />

      <Card title="Store location">
        <p className="mb-4 text-sm text-ink-500">Where riders pick up your orders.</p>
        <StoreLocationForm
          key={ctx.branchId}
          latitude={merchant?.storeLatitude ?? null}
          longitude={merchant?.storeLongitude ?? null}
          address={merchant?.address ?? null}
          phone={merchant?.phoneNumber ?? null}
        />
      </Card>

      <Card title="Delivery by distance">
        <p className="mb-4 text-sm text-ink-500">
          Customers send their location and the fee is worked out from your store.
        </p>
        <DistanceDeliveryForm
          current={{
            hasLocation: merchant?.storeLatitude != null && merchant.storeLongitude != null,
            baseFeeNaira: merchant?.deliveryBaseFeeKobo != null ? merchant.deliveryBaseFeeKobo / 100 : null,
            perKmNaira: merchant?.deliveryPerKmKobo != null ? merchant.deliveryPerKmKobo / 100 : null,
            maxKm: merchant?.deliveryMaxKm ?? null,
            enabled: merchant ? isDistancePricingEnabled(merchant) : false,
          }}
        />
      </Card>

      <Card title="Delivery areas">
        <p className="mb-4 text-sm text-ink-500">
          Set a fee for each area. Add other names people use for it.
        </p>
        <ZoneForm />
        {zones.length ? (
          <ul className="mt-4 divide-y divide-ink-900/5">
            {zones.map((zone) => (
              <li
                key={zone.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-medium text-ink-900">{zone.name}</p>
                    <Badge tone={zone.active ? "success" : "neutral"}>
                      {zone.active ? "Active" : "Hidden"}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-500">
                    {zone.aliases.length ? `Also called: ${zone.aliases.join(", ")}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <form
                    action={updateZoneFeeAction}
                    className="flex items-center gap-2"
                  >
                    <input type="hidden" name="id" value={zone.id} />
                    <label
                      className="text-xs text-ink-500"
                      htmlFor={`fee-${zone.id}`}
                    >
                      Fee
                    </label>
                    <input
                      id={`fee-${zone.id}`}
                      name="feeNaira"
                      type="number"
                      min={0}
                      step="0.01"
                      defaultValue={zone.feeKobo / 100}
                      className="w-28 rounded-lg border border-ink-900/10 bg-surface px-2 py-1.5 text-sm tabular-nums"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                    >
                      Save
                    </button>
                  </form>
                  <form action={toggleZoneActiveAction}>
                    <input type="hidden" name="id" value={zone.id} />
                    <button
                      type="submit"
                      className="rounded-lg border border-ink-900/10 px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-900/5"
                    >
                      {zone.active ? "Hide" : "Show"}
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-4">
            <EmptyState
              title="No delivery areas"
              hint="Add an area or a Pickup option."
            />
          </div>
        )}
      </Card>
    </div>
  );
}
