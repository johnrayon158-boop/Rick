import Image from "next/image";
import QRCode from "qrcode";

export async function AttendanceCodeQr({ code }: { code: string }) {
  const configuredOrigin =
    process.env.NEXT_PUBLIC_SITE_URL ??
    (process.env.NODE_ENV === "development" ? "http://localhost:3000" : null);

  if (!configuredOrigin) {
    return (
      <p className="text-sm text-muted">
        Configure NEXT_PUBLIC_SITE_URL to display an attendance QR code.
      </p>
    );
  }

  const origin = new URL(configuredOrigin);
  if (origin.protocol !== "https:" && origin.protocol !== "http:") {
    throw new Error("NEXT_PUBLIC_SITE_URL must use HTTP or HTTPS.");
  }

  const attendanceUrl = new URL("/attendance", origin);
  attendanceUrl.searchParams.set("code", code);
  const image = await QRCode.toDataURL(attendanceUrl.toString(), {
    errorCorrectionLevel: "Q",
    margin: 1,
    width: 224,
  });

  return (
    <div className="flex flex-col items-center gap-3">
      <Image
        alt="QR code that opens authenticated JWL attendance with today's code prefilled"
        className="h-56 w-56 rounded-xl border border-line bg-white p-2"
        height={224}
        src={image}
        unoptimized
        width={224}
      />
      <p className="max-w-xs text-center text-xs leading-5 text-muted">
        Scanning opens the sign-in-protected attendance page. Staff must be
        logged into their own account to record an event.
      </p>
    </div>
  );
}
