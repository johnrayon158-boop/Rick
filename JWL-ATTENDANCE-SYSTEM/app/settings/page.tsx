import { Suspense } from "react";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { getWorkplaceLocationSettings } from "@/services/workplace-location-settings";
import { saveWorkplaceLocationSettings } from "./actions";

const statusMessages: Record<string, string> = {
  saved: "Workplace location settings have been saved.",
  "invalid-settings": "Select a valid out-of-area attendance rule.",
  "invalid-location": "Check the coordinates and radius entered for each centre.",
  "missing-location":
    "Set an authorised location for every active centre before enabling verification.",
};

async function SettingsContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePermission(APP_PERMISSIONS.MANAGE_SETTINGS);
  const [{ centres, locations, settings }, params] = await Promise.all([
    getWorkplaceLocationSettings(),
    searchParams,
  ]);
  const status = typeof params.status === "string" ? params.status : "";
  const statusMessage = statusMessages[status];

  return (
    <div className="min-h-screen bg-background lg:flex">
      <AppSidebar role={user.role} section="settings" />
      <div className="min-w-0 flex-1">
        <AppHeader
          fullName={user.profile.full_name}
          role={user.role}
          section="settings"
        />
        <main className="px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="mx-auto max-w-4xl space-y-6">
            <header>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-jwl-green">
                Administration
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-jwl-dark-green">
                Admin settings
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
                Configure optional workplace location verification for
                attendance.
              </p>
            </header>

            {statusMessage && (
              <p
                aria-live="polite"
                className={`rounded-xl border px-4 py-3 text-sm font-medium ${
                  status === "saved"
                    ? "border-jwl-green/20 bg-jwl-green/5 text-jwl-dark-green"
                    : "border-red-200 bg-red-50 text-red-800"
                }`}
              >
                {statusMessage}
              </p>
            )}

            <form action={saveWorkplaceLocationSettings} className="space-y-6">
              <Card>
                <CardTitle>Workplace location verification</CardTitle>
                <CardDescription className="mt-2">
                  GPS verification is off unless you enable it here. When
                  enabled, staff are told before they record attendance. JWL
                  stores the verification result, not staff GPS coordinates.
                </CardDescription>
                <label className="mt-5 flex min-h-12 items-center gap-3 text-sm font-semibold text-jwl-dark-green">
                  <input
                    className="h-5 w-5 accent-jwl-green"
                    defaultChecked={settings.enabled}
                    name="locationEnabled"
                    type="checkbox"
                  />
                  Enable location verification for attendance
                </label>

                <label className="mt-5 grid gap-2 text-sm font-semibold text-jwl-dark-green">
                  When a location is outside or cannot be verified
                  <select
                    className="min-h-11 rounded-xl border border-line bg-white px-3 font-normal text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                    defaultValue={settings.outside_behavior}
                    name="outsideBehavior"
                  >
                    <option value="prevent">
                      Prevent attendance unless location is verified inside
                    </option>
                    <option value="flag">
                      Allow attendance and flag it for HR review
                    </option>
                  </select>
                </label>
              </Card>

              <section aria-labelledby="workplace-locations-title">
                <div className="mb-3">
                  <h2
                    className="text-lg font-bold text-jwl-dark-green"
                    id="workplace-locations-title"
                  >
                    Authorised workplace locations
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-muted">
                    Enter the workplace centre point and an allowed radius for
                    each active centre. Radius must be between 25 and 5,000
                    metres.
                  </p>
                </div>
                {centres.length === 0 ? (
                  <Card>
                    <CardTitle>No active centres</CardTitle>
                    <CardDescription className="mt-2">
                      Activate a centre before configuring workplace
                      verification.
                    </CardDescription>
                  </Card>
                ) : (
                  <div className="space-y-4">
                    {centres.map((centre) => {
                      const location = locations.get(centre.id);
                      return (
                        <Card key={centre.id}>
                          <CardTitle>
                            {centre.name} ({centre.code})
                          </CardTitle>
                          <div className="mt-4 grid gap-4 sm:grid-cols-3">
                            <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
                              Latitude
                              <input
                                className="min-h-11 rounded-xl border border-line bg-white px-3 font-normal text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                                defaultValue={location?.latitude ?? ""}
                                max="90"
                                min="-90"
                                name={`latitude-${centre.id}`}
                                placeholder="e.g. -1.2864"
                                step="any"
                                type="number"
                              />
                            </label>
                            <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
                              Longitude
                              <input
                                className="min-h-11 rounded-xl border border-line bg-white px-3 font-normal text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                                defaultValue={location?.longitude ?? ""}
                                max="180"
                                min="-180"
                                name={`longitude-${centre.id}`}
                                placeholder="e.g. 36.8172"
                                step="any"
                                type="number"
                              />
                            </label>
                            <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
                              Radius (metres)
                              <input
                                className="min-h-11 rounded-xl border border-line bg-white px-3 font-normal text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                                defaultValue={location?.radius_meters ?? 150}
                                max="5000"
                                min="25"
                                name={`radius-${centre.id}`}
                                step="1"
                                type="number"
                              />
                            </label>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                )}
              </section>

              <Button className="min-h-12 w-full sm:w-auto" type="submit">
                Save location settings
              </Button>
            </form>
          </div>
        </main>
      </div>
    </div>
  );
}

export default function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <main
          aria-live="polite"
          className="min-h-screen bg-background px-4 py-10 text-muted"
        >
          <p className="mx-auto max-w-4xl">Loading admin settings...</p>
        </main>
      }
    >
      <SettingsContent searchParams={searchParams} />
    </Suspense>
  );
}
