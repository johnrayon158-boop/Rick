import Image from "next/image";
import Link from "next/link";

interface JwlLogoProps {
  compact?: boolean;
  href?: string;
}

export function JwlLogo({ compact = false, href = "/" }: JwlLogoProps) {
  return (
    <Link
      aria-label="JWL Staff Attendance home"
      className="inline-flex min-w-0 items-center"
      href={href}
    >
      <Image
        alt="Jesuit Worldwide Learning — Higher Education at the Margins"
        className={compact ? "h-auto w-[100px] sm:w-32" : "h-auto w-48"}
        height={157}
        loading="eager"
        sizes={compact ? "(min-width: 640px) 128px, 100px" : "192px"}
        src="/jwl-logo.jpeg"
        width={245}
      />
    </Link>
  );
}
