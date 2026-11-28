import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AttendanceCodeQr } from "@/components/daily-codes/attendance-qr";
import { regenerateDailyAccessCodeAction } from "./actions";
import {
  getDailyCodeCentres,
  getOrIssueDailyAccessCode,
} from "@/services/daily-access-codes";
import { z } from "zod";

interface DailyCodesPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function DailyCodesPage({
  searchParams,
}: DailyCodesPageProps) {
  const params = await searchParams;
  const requestedCentre = z
    .uuid()
    .safeParse(typeof params.centre === "string" ? params.centre : "");
  const [centres] = await Promise.all([getDailyCodeCentres()]);
  const selectedCentre =
    centres.find((centre) => centre.id === requestedCentre.data) ?? centres[0];
  const dailyCode = selectedCentre
    ? await getOrIssueDailyAccessCode(selectedCentre.id)
    : null;
  const status = typeof params.status === "string" ? params.status : "";

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-jwl-green">
          Attendance administration
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-jwl-dark-green">
          Daily attendance access code
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          A centre-local code is created on the first visit of each scheduled
          workday and expires automatically at local midnight.
        </p>
      </header>

      {status === "regenerated" && (
        <p
          aria-live="polite"
          className="rounded-xl border border-jwl-green/20 bg-jwl-green/5 px-4 py-3 text-sm font-medium text-jwl-dark-green"
        >
          The previous code has been revoked and a new code is active.
        </p>
      )}
      {status === "no-workday" && (
        <p
          aria-live="polite"
          className="rounded-xl border border-jwl-gold/50 bg-jwl-gold/15 px-4 py-3 text-sm font-medium text-jwl-dark-green"
        >
          No active staff work schedule is configured for this centre today.
        </p>
      )}

      {!selectedCentre ? (
        <Card>
          <CardTitle>No active centres</CardTitle>
          <CardDescription className="mt-2">
            Activate a centre and assign an active staff work schedule before
            issuing attendance codes.
          </CardDescription>
        </Card>
      ) : (
        <>
          <Card>
            <CardTitle>Centre</CardTitle>
            <CardDescription>
              Select a centre to view its current access code.
            </CardDescription>
            <form className="mt-4 flex flex-wrap items-end gap-3" method="get">
              <label className="grid min-w-56 flex-1 gap-2 text-sm font-semibold text-jwl-dark-green">
                Centre
                <select
                  className="min-h-11 rounded-xl border border-line bg-white px-3 font-normal text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                  defaultValue={selectedCentre.id}
                  name="centre"
                >
                  {centres.map((centre) => (
                    <option key={centre.id} value={centre.id}>
                      {centre.name} ({centre.code})
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" variant="outline">
                View code
              </Button>
            </form>
          </Card>

          {dailyCode ? (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(17rem,0.7fr)]">
              <Card tone="sky">
                <CardTitle>Current access code</CardTitle>
                <CardDescription>
                  {dailyCode.centreName} · valid for {dailyCode.validOn}
                </CardDescription>
                <p
                  aria-label="Current daily attendance access code"
                  className="mt-6 break-all rounded-xl border border-white/80 bg-white px-4 py-5 text-center font-mono text-2xl font-bold tracking-[0.18em] text-jwl-dark-green sm:text-3xl"
                >
                  {dailyCode.code}
                </p>
                <p className="mt-3 text-sm text-muted">
                  Expires at{" "}
                  {new Intl.DateTimeFormat("en", {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: selectedCentre.timezone,
                  }).format(new Date(dailyCode.expiresAt))}{" "}
                  ({selectedCentre.timezone}).
                </p>
                <form action={regenerateDailyAccessCodeAction} className="mt-5">
                  <input
                    name="centreId"
                    type="hidden"
                    value={selectedCentre.id}
                  />
                  <Button type="submit" variant="outline">
                    Regenerate code
                  </Button>
                </form>
              </Card>

              <Card>
                <CardTitle>Authenticated QR code</CardTitle>
                <CardDescription>
                  Staff scan this code to open their attendance form.
                </CardDescription>
                <CardContent className="mt-4 flex justify-center">
                  <AttendanceCodeQr code={dailyCode.code} />
                </CardContent>
              </Card>
            </div>
          ) : (
            <Card>
              <CardTitle>Code not available</CardTitle>
              <CardDescription className="mt-2">
                A code is issued only on a scheduled workday with an active
                staff schedule at this centre.
              </CardDescription>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
